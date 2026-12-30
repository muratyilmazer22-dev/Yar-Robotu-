"""LightGBM eğitimi. Girdi (stdin yolu): scripts/win-model/train.js'in yazdığı satırlar. Çıktı: ağaçlar.

Ayarlar sabittir, sonuca bakılarak değiştirilmez. Amaç fonksiyonu koşu içi softmax'tır: ağaçlar
üs × ln(AGF payı) değerinin üstüne yalnız AGF'nin eksik fiyatladığını ekler. Bilgi katmanı (lib/race-knowledge.js
`layerRow`) ağaçların da açıklamadığı kısma cezalı tek katsayı verir.
Kullanım: python3 train.py <girdi.json> <çıktı.json>
"""
import json
import sys

import lightgbm as lgb
import numpy as np
from scipy.optimize import minimize

PARAMS = dict(num_leaves=7, learning_rate=0.05, min_data_in_leaf=60, lambda_l2=10, feature_fraction=0.8,
              bagging_fraction=0.8, bagging_freq=1, seed=7, verbose=-1, num_threads=1, deterministic=True)
ROUNDS = 40
LOG_MARKET = 17
RIDGE = 20


def pack(samples):
    x = np.array([row for sample in samples for row in sample["x"]], float)
    y = np.array([value / sum(sample["y"]) for sample in samples for value in sample["y"]], float)
    group = np.repeat(np.arange(len(samples)), [len(sample["y"]) for sample in samples])
    return x, y, group, len(samples)


def softmax(logits, group, count):
    top = np.full(count, -1e9)
    np.maximum.at(top, group, logits)
    powered = np.exp(logits - top[group])
    return powered / np.bincount(group, powered, count)[group]


def fit_exponent(x, y, group, count):
    market = x[:, LOG_MARKET]

    def loss(weight):
        p = softmax(weight[0] * market, group, count)
        return -(y * np.log(np.maximum(p, 1e-12))).sum(), np.array([(market * (p - y)).sum()])

    return float(minimize(loss, [1.0], jac=True, method="L-BFGS-B").x[0])


def fit_layer(samples, base, y, group, count):
    layer = np.array([row for sample in samples for row in sample["k"]], float)

    def loss(weights):
        p = softmax(base + layer @ weights, group, count)
        return -(y * np.log(np.maximum(p, 1e-12))).sum() + RIDGE * weights @ weights, layer.T @ (p - y) + 2 * RIDGE * weights

    return minimize(loss, np.zeros(layer.shape[1]), jac=True, method="L-BFGS-B").x


def compact(node, nodes):
    """dump_model ağacı → [[ölçüt, eşik, sol, sağ], ...]; yaprak [değer]."""
    index = len(nodes)
    nodes.append(None)
    sides = []
    for side in ("left_child", "right_child"):
        child = node[side]
        sides.append([round(child["leaf_value"], 6)] if "leaf_value" in child else compact(child, nodes))
    # Eşik kırpılmaz: yuvarlama atı ağacın öteki dalına düşürürdü.
    nodes[index] = [node["split_feature"], node["threshold"], *sides]
    return index


def fit(samples, foreign):
    x, y, group, count = pack(samples)
    exponent = fit_exponent(x, y, group, count) if foreign else 1.0
    start = exponent * x[:, LOG_MARKET]

    def objective(prediction, _):
        p = softmax(prediction + start, group, count)
        return p - y, np.maximum(p * (1 - p), 1e-6)

    booster = lgb.train(dict(PARAMS, objective=objective), lgb.Dataset(x, label=y), num_boost_round=ROUNDS)
    trees = []
    for info in booster.dump_model()["tree_info"]:
        root = info["tree_structure"]
        if "leaf_value" in root:
            trees.append([[round(root["leaf_value"], 6)]])
            continue
        nodes = []
        compact(root, nodes)
        trees.append(nodes)
    layer = fit_layer(samples, start + booster.predict(x), y, group, count)
    return dict(exponent=round(exponent, 6), races=count, layer=[round(value, 6) for value in layer.tolist()], trees=trees)


def main():
    source, target = sys.argv[1:3]
    with open(source, encoding="utf8") as file:
        data = json.load(file)
    result = {}
    for scope, item in data.items():
        samples = item["samples"]
        walk = [fit([sample for sample in samples if sample["week"] < week], scope == "foreign") for week in range(1, item["weeks"] + 1)]
        result[scope] = dict(walk=walk, final=fit(samples, scope == "foreign"))
        print(scope, len(samples), "koşu ·", item["weeks"], "hafta · üs", result[scope]["final"]["exponent"], flush=True)
    with open(target, "w", encoding="utf8") as file:
        json.dump(result, file)


if __name__ == "__main__":
    main()
