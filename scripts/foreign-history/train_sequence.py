"""Yabancı gidişat ağının eğitimi (lib/foreign-form.js girdileri). Kullanım: python3 train_sequence.py <klasör>  (train.js, train.py'den sonra çağırır)

Ağ ve ayarları yerli ağın aynısıdır (scripts/long-history/train_net.py); yabancı sonuç dosyası derece yazmadığı için
yardımcı hedef yalnız bitiş sırasıdır.
"""
import json
import os
import sys
from datetime import date

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "long-history"))
import train_net as net  # noqa: E402
import numpy as np  # noqa: E402


def load(folder):
    meta = json.load(open(os.path.join(folder, "meta.json"), encoding="utf8"))
    size = np.array(meta["sizes"])
    start = np.r_[0, np.cumsum(size)]
    rows = np.fromfile(os.path.join(folder, "rows.f64")).reshape(-1, len(meta["columns"])).astype("f4")
    past = np.fromfile(os.path.join(folder, "sequences.f32"), dtype="f4").reshape(len(rows), -1, len(meta["starts"]) + 1)
    finish = np.array(meta["finish"])
    helper = np.zeros((len(rows), 2), "f4")
    for a, b in zip(start[:-1], start[1:]):
        order = np.where(finish[a:b] < 90, 1 - (finish[a:b] - 1) / max(1, b - a - 1), 0.0)
        helper[a:b] = ((order - order.mean()) * 2)[:, None]
    return dict(meta=meta, size=size, start=start, race=np.repeat(np.arange(len(size)), size), rows=rows, past=past[:, :, 1:], known=past[:, :, 0],
                day=np.array([date.fromisoformat(day).toordinal() for day in meta["dates"]]), finish=finish, market=rows[:, meta["columns"].index("logMarket")], helper=helper)


def setup(folder):
    net.DATA = load(folder)


if __name__ == "__main__":
    net.setup = setup
    net.main()
