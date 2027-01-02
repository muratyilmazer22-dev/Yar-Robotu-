"""Gidişat ağının eğitimi (lib/form-sequence.js). Kullanım: python3 train_net.py <klasör>  (train.js, train.py'den sonra çağırır)

Girdi: train.js'nin yazdığı satırlar (rows.f64 + extras.f64 + sequences.f32) ve train.py'nin dereceleri (ratings.f64).
Ayarlar 2022-07 – 2024-06 seçim döneminde sabitlendi, 2024-07 – 2026-12'de bir kez sınandı (docs/GIDISAT-AGI-OLCUMU.md);
sonuca bakılarak değiştirilmez.
  hedef   : ilk üç sıra (1 / 0,3 / 0,09) ve 0,3 ağırlıkla yardımcı hedef: kazanana uzaklık ile bitiş sırası. Yardımcı hedef
            yalnız eğitimde kullanılır; ağın yayınlanan çıktısı tek puandır.
  ağ      : 24 genişlikte koşu okuyucu, 32 genişlikte at katmanı, 6 tohumun ortalaması.
"""
import json
import os
import sys
from datetime import date
from multiprocessing import get_context

os.environ["XLA_FLAGS"] = "--xla_cpu_multi_thread_eigen=false intra_op_parallelism_threads=1"
os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")

import numpy as np

SEEDS, EPOCHS, BATCH, RATE, DECAY = 6, 10, 64, 1.5e-3, 0.05
HORSE, START_WIDTH, DROP, DROP_INPUT, DROP_MEMORY, SKIP, HELPER = 32, 24, 0.2, 0.15, 0.2, 1.0, 0.3
PLACES = ((1, 1.0), (2, 0.3), (3, 0.09))
FIELD = 20
NAMES = dict(start1="s1", start2="s2", query="q", key="k", today="z", join="h", field="h2", out="o", line="lin")
# Denetim için ham girdisiyle birlikte yazılan koşu sayısı (train.js aynı puanı JavaScript ile yeniden hesaplar).
CHECKED = 40


def load(folder):
    meta = json.load(open(os.path.join(folder, "meta.json"), encoding="utf8"))
    size = np.array(meta["sizes"])
    start = np.r_[0, np.cumsum(size)]
    race = np.repeat(np.arange(len(size)), size)
    rows = np.fromfile(os.path.join(folder, "rows.f64")).reshape(-1, len(meta["columns"]))
    rated = [meta["columns"].index(f"rating:{name}") for name in meta["ratings"]] + [meta["columns"].index("rating:total")]
    rows[:, rated] = np.fromfile(os.path.join(folder, "ratings.f64")).reshape(-1, len(rated))
    rows = np.hstack([rows, np.fromfile(os.path.join(folder, "extras.f64")).reshape(len(rows), -1)]).astype("f4")
    past = np.fromfile(os.path.join(folder, "sequences.f32"), dtype="f4").reshape(len(rows), -1, len(meta["starts"]) + 1)
    return dict(meta=meta, size=size, start=start, race=race, rows=rows, past=past[:, :, 1:], known=past[:, :, 0],
                day=np.array([date.fromisoformat(day).toordinal() for day in meta["dates"]]), finish=np.array(meta["finish"]),
                market=rows[:, meta["columns"].index("logMarket")], helper=helper(np.array(meta["times"], float), np.array(meta["finish"]), start))


def helper(times, finish, start):
    """Koşu içinde kazanana uzaklık (%) ve bitiş sırası; derecesi üçten az koşuda boş."""
    out = np.full((len(times), 2), np.nan, "f4")
    for a, b in zip(start[:-1], start[1:]):
        seconds, place = times[a:b], finish[a:b]
        known = seconds > 20
        if known.sum() < 3:
            continue
        behind = np.where(known, np.maximum(-6, -100 * np.log(np.where(known, seconds, 1e9) / seconds[known].min())), -6)
        order = np.where(place < 90, 1 - (place - 1) / max(1, b - a - 1), 0.0)
        out[a:b, 0], out[a:b, 1] = (behind - behind.mean()) / 2, (order - order.mean()) * 2
    return out


DATA = None


def setup(folder):
    global DATA
    DATA = load(folder)


def fit(job):
    """Bir tohum: `cut` gününden önceki koşularla ağırlıklar ve son koşulardaki puanlar."""
    import jax
    import jax.numpy as jnp
    import optax

    cut, seed = job
    data = DATA
    races = np.flatnonzero(data["day"] < date.fromisoformat(cut).toordinal())
    last = data["start"][races[-1] + 1]
    center, spread = data["rows"][:last].mean(0, dtype=float), data["rows"][:last].std(0, dtype=float) + 1e-6
    rows = np.clip((data["rows"][:last] - center.astype("f4")) / spread.astype("f4"), -5, 5)
    count = np.minimum(FIELD, data["size"][races])
    slots = np.arange(FIELD)[None]
    mask = slots < count[:, None]
    index, mask = np.where(mask, data["start"][races][:, None] + slots, 0), mask.astype("f4")
    past, known, market, finish, aim = data["past"], data["known"], data["market"], data["finish"].astype("f4"), data["helper"]
    width, inputs = rows.shape[1], past.shape[2]

    key = jax.random.PRNGKey(seed * 7919 + 1)
    keys = jax.random.split(key, 14)
    layer = lambda k, a, b: {"w": jax.random.normal(k, (a, b)) * (1 / a) ** 0.5, "b": jnp.zeros(b)}
    empty = lambda a, b: {"w": jnp.zeros((a, b)), "b": jnp.zeros(b)}
    weights = dict(s1=layer(keys[0], inputs, START_WIDTH), s2=layer(keys[1], START_WIDTH, START_WIDTH), q=layer(keys[2], width, START_WIDTH), k=layer(keys[6], START_WIDTH, START_WIDTH),
                   z=layer(keys[3], width, HORSE), h=layer(keys[4], HORSE + START_WIDTH, HORSE), h2=layer(keys[5], 2 * HORSE, START_WIDTH),
                   o=empty(START_WIDTH, 1), lin=empty(width, 1), ax=layer(keys[7], START_WIDTH, 2))
    line = lambda p, x: x @ p["w"] + p["b"]
    act = jax.nn.gelu
    drop = lambda k, x, rate, on: jnp.where(on, x * jax.random.bernoulli(k, 1 - rate, x.shape) / (1 - rate), x)

    def net(p, today, starts, seen, runs, k, on):
        a, b, c, e = jax.random.split(k, 4)
        today = drop(a, today, DROP_INPUT, on)
        read = act(line(p["s2"], act(line(p["s1"], starts))))
        match = (line(p["k"], read) * line(p["q"], today)[..., None, :]).sum(-1) / START_WIDTH ** 0.5
        match = jnp.where(seen > 0, match, -1e9)
        share = jnp.where(seen.sum(-1)[..., None] > 0, jax.nn.softmax(match, -1), 0.0)
        memory = (share[..., None] * read).sum(-2)
        horse = act(line(p["h"], jnp.concatenate([act(line(p["z"], today)), drop(b, memory, DROP_MEMORY, on)], -1)))
        horse = drop(c, horse, DROP, on)
        runs = runs[..., None]
        field = (horse * runs).sum(-2, keepdims=True) / runs.sum(-2, keepdims=True)
        top = drop(e, act(line(p["h2"], jnp.concatenate([horse, jnp.broadcast_to(field, horse.shape)], -1))), DROP, on)
        score = (line(p["o"], top) + SKIP * line(p["lin"], today))[..., 0]
        return (score, line(p["ax"], top)) if on else score

    def loss(p, today, starts, seen, runs, offset, place, wanted, k):
        score, guess = net(p, today, starts, seen, runs, k, True)
        score = offset + score
        usable = jnp.isfinite(wanted[..., 0]) * runs
        total = jnp.maximum(usable.sum(-1, keepdims=True), 1)
        guess = guess - (guess * usable[..., None]).sum(-2, keepdims=True) / total[..., None]
        value = HELPER * ((((guess - jnp.nan_to_num(wanted)) ** 2).sum(-1) * usable).sum(-1) / total[..., 0]).mean()
        for rank, share in PLACES:
            left = (runs > 0) & (place >= rank)
            chance = jax.nn.log_softmax(jnp.where(left, score, -1e9), -1)
            hit = (place == rank) * runs
            value += share * (-(hit * jnp.where(left, chance, 0)).sum(-1) / jnp.maximum(hit.sum(-1), 1)).mean()
        return value

    steps = EPOCHS * (len(races) // BATCH)
    rule = optax.chain(optax.clip_by_global_norm(1.0), optax.adamw(optax.warmup_cosine_decay_schedule(0, RATE, 200, steps), weight_decay=DECAY))
    memory = rule.init(weights)

    @jax.jit
    def step(p, state, *batch):
        slope = jax.grad(loss)(p, *batch)
        change, state = rule.update(slope, state, p)
        return optax.apply_updates(p, change), state

    order, done = np.random.default_rng(seed), 0
    for _ in range(EPOCHS):
        shuffled = order.permutation(len(races))
        for first in range(0, len(races) - BATCH + 1, BATCH):
            pick = shuffled[first:first + BATCH]
            at = index[pick]
            weights, memory = step(weights, memory, rows[at], past[at], known[at], mask[pick], market[at], finish[at], aim[at], jax.random.fold_in(key, done))
            done += 1
    tail = np.arange(len(races) - CHECKED, len(races))
    scores = np.asarray(net(weights, rows[index[tail]], past[index[tail]], known[index[tail]], mask[tail], key, False))
    return dict(layers={name: pack(weights[short]) for name, short in NAMES.items()}, center=center.tolist(), spread=spread.tolist(),
                scores=[scores[i][: count[race]].tolist() for i, race in enumerate(tail)])


def pack(layer):
    """Katman → ölçek + 16 bitlik tam sayılar (base64): önce ağırlıklar (girdi × çıktı), sonra sabitler."""
    import base64
    values = np.concatenate([np.asarray(layer["w"], float).reshape(-1), np.asarray(layer["b"], float).reshape(-1)])
    scale = float(np.abs(values).max()) / 32767 or 1.0
    return dict(inputs=layer["w"].shape[0], outputs=layer["w"].shape[1], scale=float(f"{scale:.9g}"), values=base64.b64encode(np.round(values / scale).astype("<i2").tobytes()).decode())


def main():
    folder = sys.argv[1]
    meta = json.load(open(os.path.join(folder, "meta.json"), encoding="utf8"))
    cuts = meta["cuts"]
    # JAX süreç kopyalamayla (fork) çalışmaz; her işçi veriyi bir kez okur.
    with get_context("spawn").Pool(min(4, os.cpu_count() or 1), initializer=setup, initargs=(folder,)) as pool:
        found = pool.map(fit, [(cut, seed) for cut in cuts for seed in range(1, SEEDS + 1)], chunksize=1)
    result = {}
    for position, cut in enumerate(cuts):
        seeds = found[position * SEEDS:(position + 1) * SEEDS]
        exact = lambda values: [float(f"{value:.7g}") for value in values]
        result[cut] = dict(net=dict(skip=SKIP, center=exact(seeds[0]["center"]), spread=exact(seeds[0]["spread"]), seeds=[seed["layers"] for seed in seeds]),
                           scores=[np.mean(horses, 0).tolist() for horses in zip(*[seed["scores"] for seed in seeds])])
        print(cut, SEEDS, "tohum", flush=True)
    with open(os.path.join(folder, "net.json"), "w", encoding="utf8") as file:
        json.dump(result, file)


if __name__ == "__main__":
    main()
