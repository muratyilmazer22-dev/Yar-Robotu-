"""Yabancı uzun geçmiş katmanının eğitimi. Kullanım: python3 train.py <klasör>  (girdiyi scripts/foreign-history/train.js yazar)

Ayarlar yerli katmanla aynıdır (scripts/long-history/train.py), sonuca bakılarak değiştirilmez: 3 tohumlu, 300 turlu,
15 yapraklı ağaçlar üs × ln(AGF payı) üstüne; kazanandan, 0,3 ve 0,09 ağırlıkla ikinci ve üçüncüden öğrenir.
Doğrusal katman aynı satırların cezalı tek katsayılarıdır. İkisinin payını train.js `WEIGHTS` yazar.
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
from scipy.optimize import minimize

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "win-model"))
from train import PARAMS, compact, softmax  # noqa: E402

ROUNDS, SEEDS, RIDGE, LIMIT = 300, 3, 20, 5
# Ağaçların öğrendiği sıralar: (kaçıncı, ağırlık)
PLACES = ((2, 0.3), (3, 0.09))
TREES = dict(PARAMS, num_leaves=15, min_data_in_leaf=600, feature_fraction=0.4)

FOLDER = sys.argv[1]
META = json.load(open(os.path.join(FOLDER, "meta.json"), encoding="utf8"))
SIZE = np.array(META["sizes"])
DAY = np.array([date.fromisoformat(day).toordinal() for day in META["dates"]])
RACE = np.repeat(np.arange(len(SIZE)), SIZE)
X = np.fromfile(os.path.join(FOLDER, "rows.f64")).reshape(-1, len(META["columns"]))
Y = np.array(META["won"], float)
FINISH = np.array(META["finish"])
MARKET = X[:, META["columns"].index("logMarket")]


def sample(day):
    rows = DAY[RACE] < date.fromisoformat(day).toordinal()
    return rows, RACE[rows], int(RACE[rows][-1]) + 1


def fit_exponent(day):
    rows, group, count = sample(day)
    market, won = MARKET[rows], Y[rows]

    def loss(weight):
        p = softmax(weight[0] * market, group, count)
        return -(won * np.log(np.maximum(p, 1e-12))).sum(), np.array([(market * (p - won)).sum()])

    return float(minimize(loss, [1.0], jac=True, method="L-BFGS-B").x[0])


def fit_line(day):
    rows, group, count = sample(day)
    columns = [index for index, name in enumerate(META["columns"]) if name not in META["shared"]]
    values = X[rows][:, columns]
    center, spread = values.mean(0), values.std(0) + 1e-9
    values = np.clip((values - center) / spread, -LIMIT, LIMIT)
    market, won = MARKET[rows], Y[rows]

    def loss(weights):
        p = softmax(market + values @ weights, group, count)
        return -(won * np.log(np.maximum(p, 1e-12))).sum() + RIDGE * weights @ weights, values.T @ (p - won) + 2 * RIDGE * weights

    weights = minimize(loss, np.zeros(len(columns)), jac=True, method="L-BFGS-B", options=dict(maxiter=200)).x
    return [[column, *(float(f"{value:.6g}") for value in row)] for column, *row in zip(columns, center, spread, weights)]


def boost(job):
    day, seed, exponent = job
    rows, group, count = sample(day)
    won, finish, offset = Y[rows], FINISH[rows], exponent * MARKET[rows]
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
        slope, curve = p - won, p * (1 - p)
        for left, wanted, share in places:
            p = softmax(shown[left], group[left], count)
            slope[left] += share * (p - wanted)
            curve[left] += share * p * (1 - p)
        return slope, np.maximum(curve, 1e-6)

    booster = lgb.train(dict(TREES, seed=seed, objective=objective), lgb.Dataset(X[rows], label=won), num_boost_round=ROUNDS)
    trees = []
    for info in booster.dump_model()["tree_info"]:
        nodes = []
        root = info["tree_structure"]
        if "leaf_value" in root:
            nodes = [[round(root["leaf_value"], 6)]]
        else:
            compact(root, nodes)
        trees.append(nodes)
    return trees


def main():
    result = {}
    with Pool(min(4, os.cpu_count() or 1)) as pool:
        for day in META["cuts"]:
            exponent = fit_exponent(day)
            line = pool.apply_async(fit_line, [day])
            forests = pool.map(boost, [(day, seed, exponent) for seed in range(SEEDS)], chunksize=1)
            result[day] = dict(races=sample(day)[2], exponent=round(exponent, 6), scale=1 / SEEDS, line=line.get(), trees=[tree for forest in forests for tree in forest])
            print(day, result[day]["races"], "koşu · üs", result[day]["exponent"], flush=True)
    with open(os.path.join(FOLDER, "out.json"), "w", encoding="utf8") as file:
        json.dump(result, file)


if __name__ == "__main__":
    main()
