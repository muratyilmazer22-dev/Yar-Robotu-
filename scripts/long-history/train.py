"""Uzun geçmiş katmanının eğitimi. Kullanım: python3 train.py <klasör>  (girdiyi scripts/long-history/train.js yazar)

Ayarlar 2025 seçim yılında sabitlendi (docs/SURUM-GECMISI.md, "BEŞ YILLIK ARŞİVLE EĞİTİLEN YERLİ MODEL"); sonuca
bakılarak değiştirilmez.
  dereceler : Plackett-Luce, ilk 4 sıra, sabit terim ln(AGF payı); 240 gün yarı ömür. Eğitim satırına o AYDAN önceki
              sonuçlarla kurulan derece yazılır, yayına son derece gider.
  model     : 3 tohumlu, 300 turlu, 15 yapraklı ağaçlar ve cezalı doğrusal model; ikisi de ln(AGF payı) üstüne. Payları
              train.js `WEIGHTS` yazar (üçüncü ses: train_net.py). Ağaçlar yalnız
              kazanandan değil, 0,3 ve 0,09 ağırlıkla ikinci ve üçüncüden de öğrenir. Ayarlar v376'da 2022-07 – 2024-06 seçim
              döneminde belirlendi (docs/AT-ISABETI-DENEYI.md).
"""
import json
import os
import sys
from datetime import date
from multiprocessing import Pool

os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")

import lightgbm as lgb
import numpy as np
import scipy.sparse as sparse
from scipy.optimize import minimize

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "win-model"))
from train import PARAMS, compact, softmax  # noqa: E402

RATING_PENALTY = dict(jockey=8, trainer=15, owner=20, sire=20, jockeyVenue=25, jockeySurface=25, sireSurface=30, horse=6)
RATING_HALF_LIFE, RATING_DEPTH, RATING_DISCOUNT, RATING_MIN_RACES = 240, 4, 0.8, 300
ROUNDS, SEEDS, RIDGE = 300, 3, 500
# Ağaçların öğrendiği sıralar: (kaçıncı, ağırlık)
PLACES = ((2, 0.3), (3, 0.09))
TREES = dict(PARAMS, num_leaves=15, learning_rate=0.05, min_data_in_leaf=600, feature_fraction=0.4)

FOLDER = sys.argv[1]
META = json.load(open(os.path.join(FOLDER, "meta.json"), encoding="utf8"))
SIZE = np.array(META["sizes"])
START = np.r_[0, np.cumsum(SIZE)]
DAY = np.array([date.fromisoformat(day).toordinal() for day in META["dates"]])
X = np.fromfile(os.path.join(FOLDER, "rows.f64")).reshape(-1, len(META["columns"]))
KEYS = np.fromfile(os.path.join(FOLDER, "keys.i32"), dtype=np.int32).reshape(-1, len(META["ratings"]))
FINISH = np.array(META["finish"])
Y = np.array(META["won"], float)
RACE = np.repeat(np.arange(len(SIZE)), SIZE)
Y = Y / np.bincount(RACE, Y, len(SIZE))[RACE]
COLUMN = {name: index for index, name in enumerate(META["columns"])}
MARKET = X[:, COLUMN["logMarket"]]
RATING_COLUMNS = [COLUMN[f"rating:{name}"] for name in META["ratings"]]
ordinal = lambda day: date.fromisoformat(day).toordinal()


def stages(before):
    """İlk RATING_DEPTH sıra ayrı birer seçimdir: birinci bütün sahadan, ikinci kalanlardan..."""
    rows = np.where(DAY[RACE] < before)[0]
    race = RACE[rows]
    index, target, scale, group = [rows], [Y[rows]], [np.ones(len(rows))], [race * RATING_DEPTH]
    for step in range(1, RATING_DEPTH):
        left = FINISH[rows] > step
        item, owner = rows[left], race[left]
        hit = (FINISH[item] == step + 1).astype(float)
        total, count = np.bincount(owner, hit, len(SIZE))[owner], np.bincount(owner, minlength=len(SIZE))[owner]
        keep = (total > 0) & (count > 2)
        index.append(item[keep])
        target.append((hit / np.maximum(total, 1))[keep])
        scale.append(np.full(keep.sum(), RATING_DISCOUNT ** step))
        group.append(owner[keep] * RATING_DEPTH + step)
    unique, group = np.unique(np.concatenate(group), return_inverse=True)
    return np.concatenate(index), np.concatenate(target), np.concatenate(scale), group, len(unique)


def fit_ratings(day):
    """`day`den önceki sonuçlarla her ismin AGF üstü derecesi: anahtar numarası → değer."""
    before = ordinal(day)
    values = np.zeros(len(META["keys"]) + 1)
    if (DAY < before).sum() < RATING_MIN_RACES:
        return values
    index, target, scale, group, count = stages(before)
    weight = 0.5 ** ((before - DAY[RACE[index]]) / RATING_HALF_LIFE)
    used, columns = np.unique(KEYS[index], return_inverse=True)
    columns = columns.reshape(-1)
    known = used[columns] >= 0
    design = sparse.csr_matrix((np.ones(known.sum()), (np.repeat(np.arange(len(index)), KEYS.shape[1])[known], columns[known])), shape=(len(index), len(used)))
    turned = design.T.tocsr()
    penalty = np.array([RATING_PENALTY[META["keys"][key].split(":", 1)[0]] if key >= 0 else 1.0 for key in used], float)
    offset = scale * MARKET[index]

    def loss(vector):
        p = softmax(offset * (1 + vector[-1]) + design @ vector[:-1], group, count)
        error = weight * (p - target)
        return (-(weight * target * np.log(np.maximum(p, 1e-12))).sum() + penalty @ vector[:-1] ** 2,
                np.r_[turned @ error + 2 * penalty * vector[:-1], offset @ error])

    best = minimize(loss, np.zeros(len(used) + 1), jac=True, method="L-BFGS-B", options=dict(maxiter=120)).x
    values[used] = best[:-1]
    values[-1] = 0
    return values


def months(until):
    first = META["dates"][0][:7]
    year, month = int(first[:4]), int(first[5:])
    while f"{year}-{month:02d}-01" < until:
        yield f"{year}-{month:02d}-01"
        year, month = (year, month + 1) if month < 12 else (year + 1, 1)


def fill_ratings(pool, until):
    starts = list(months(until))
    limits = [ordinal(day) for day in starts] + [10 ** 9]
    raw = np.zeros((len(X), len(RATING_COLUMNS)))
    for position, values in enumerate(pool.map(fit_ratings, starts, chunksize=1)):
        rows = (DAY[RACE] >= limits[position]) & (DAY[RACE] < limits[position + 1])
        raw[rows] = values[KEYS[rows]]
    centers = np.column_stack([np.bincount(RACE, raw[:, column]) for column in range(raw.shape[1])]) / SIZE[:, None]
    raw -= centers[RACE]
    X[:, RATING_COLUMNS] = raw
    X[:, COLUMN["rating:total"]] = raw.sum(1)


def boost(job):
    path, seed = job
    data = np.load(path)
    rows, target, group, offset, finish, count = data["x"], data["y"], data["group"], data["offset"], data["finish"], int(data["count"])
    places = []
    for place, share in PLACES:
        left = np.where(finish >= place)[0]
        hit = (finish[left] == place).astype(float)
        total, size = np.bincount(group[left], hit, count)[group[left]], np.bincount(group[left], minlength=count)[group[left]]
        keep = (total > 0) & (size > 2)
        places.append((left[keep], (hit / np.maximum(total, 1))[keep], share))

    def objective(prediction, _):
        shown = prediction + offset
        p = softmax(shown, group, count)
        slope, curve = p - target, p * (1 - p)
        for left, wanted, share in places:
            p = softmax(shown[left], group[left], count)
            slope[left] += share * (p - wanted)
            curve[left] += share * p * (1 - p)
        return slope, np.maximum(curve, 1e-6)

    booster = lgb.train(dict(TREES, seed=seed, objective=objective), lgb.Dataset(rows, label=target), num_boost_round=ROUNDS)
    trees = []
    for info in booster.dump_model()["tree_info"]:
        root = info["tree_structure"]
        nodes = []
        if "leaf_value" in root:
            nodes = [[round(root["leaf_value"], 6)]]
        else:
            compact(root, nodes)
        trees.append(nodes)
    return trees


def fit(pool, day):
    rows = DAY[RACE] < ordinal(day)
    group = RACE[rows]
    count = int(group[-1]) + 1
    # Favori gücü yalnız doğrusal modelde, koşu sabitleri yalnız ağaçlarda.
    tree_columns = [index for name, index in COLUMN.items() if name != "favouriteStrength"]
    line_columns = [index for name, index in COLUMN.items() if name not in ("fieldSize", "distance", "surface", "maiden", "handicap", "month")]
    path = os.path.join(FOLDER, f"train-{day}.npz")
    np.savez(path, x=X[rows][:, tree_columns], y=Y[rows], group=group, offset=MARKET[rows], finish=FINISH[rows], count=count)
    trees = [tree for forest in pool.map(boost, [(path, seed) for seed in range(SEEDS)], chunksize=1) for tree in forest]
    os.remove(path)
    trees = [[[tree_columns[node[0]], *node[1:]] if len(node) == 4 else node for node in tree] for tree in trees]
    matrix = X[rows][:, line_columns]
    first_new = [position for position, index in enumerate(line_columns) if index > COLUMN["favouriteStrength"]]
    spread = np.ones(len(line_columns))
    spread[first_new] = np.maximum(matrix[:, first_new].std(0), 1e-9)
    matrix = matrix / spread

    def loss(weights):
        p = softmax(MARKET[rows] + matrix @ weights, group, count)
        return -(Y[rows] * np.log(np.maximum(p, 1e-12))).sum() + RIDGE * weights @ weights, matrix.T @ (p - Y[rows]) + 2 * RIDGE * weights

    weights = minimize(loss, np.zeros(len(line_columns)), jac=True, method="L-BFGS-B", options=dict(maxiter=300)).x / spread
    linear = np.zeros(X.shape[1])
    linear[line_columns] = weights
    return dict(races=count, scale=1 / SEEDS, linear=[round(value, 6) for value in linear.tolist()], trees=trees)


def main():
    cuts = META["cuts"]
    with Pool(min(4, os.cpu_count() or 1)) as pool:
        ratings = dict(zip(cuts, pool.map(fit_ratings, cuts, chunksize=1)))
        fill_ratings(pool, max(cuts))
        result = {}
        for day in cuts:
            values = ratings[day]
            table = {META["keys"][key]: round(float(values[key]), 6) for key in np.flatnonzero(np.abs(values) >= 5e-4)}
            result[day] = dict(model=fit(pool, day), ratings=table)
            print(day, result[day]["model"]["races"], "koşu ·", len(table), "derece", flush=True)
    with open(os.path.join(FOLDER, "out.json"), "w", encoding="utf8") as file:
        json.dump(result, file)
    X[:, RATING_COLUMNS + [COLUMN["rating:total"]]].tofile(os.path.join(FOLDER, "ratings.f64"))


if __name__ == "__main__":
    main()
