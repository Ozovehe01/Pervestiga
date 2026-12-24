#!/usr/bin/env python3
"""Trains the network drawn on the front page and writes its run to public/relief.bin.

It is the example note's own experiment: 600 points on two spirals wound round each other, a network of
three layers of 24 ReLU units, 3,000 steps, tested on 1,000 points it never saw. src/lib/ui/relief.ts
draws what it knows at each kept step.

    pip install numpy
    python scripts/relief/train.py

The file, little-endian: how many steps are kept, units in a layer (two uint16). Then for each step: its
number and how many of the 1,000 unseen points it gets right (two uint16); every unit of the three layers,
its incoming weights and then its bias, one byte each (int8, 127 is the unit's largest); the last layer's
weights and bias (float32). A ReLU unit may be scaled up on the way in and down on the way out without
changing the answer, so each unit uses its whole byte. The input is the picture's own plane: the coil has
radius 1 around the origin, y points down, and the edge leaves it level.
"""
import struct
import sys
from pathlib import Path

import numpy as np

WIDTH, SEED, STEPS, KEEP = 24, 41, 3000, 36
TURN, FLIP = 350.0, 1  # degrees the picture is turned by, so its edge leaves level; which spiral is up


def spirals(n, seed, turns=5, noise=0.012):
    r = np.random.default_rng(seed)
    t = np.sqrt(r.random(n)) * turns * np.pi
    side = r.integers(0, 2, n)
    a = t + side * np.pi
    p = np.stack([np.cos(a), np.sin(a)], 1) * t[:, None] / (turns * np.pi)
    return p + r.normal(0, noise, p.shape), side


class Net:
    def __init__(self, sizes, rate, seed):
        r = np.random.default_rng(seed)
        self.w = [r.normal(0, np.sqrt(2 / a), (a, b)) for a, b in zip(sizes, sizes[1:])]
        self.b = [np.zeros(b) for b in sizes[1:]]
        self.rate, self.step = rate, 0
        self.m = [np.zeros_like(p) for p in self.w + self.b]
        self.v = [np.zeros_like(p) for p in self.w + self.b]

    def logit(self, x):
        self.x = [x]
        for i, (w, b) in enumerate(zip(self.w, self.b)):
            x = x @ w + b
            if i < len(self.w) - 1:
                x = np.maximum(x, 0)
            self.x.append(x)
        return x[:, 0]

    def train(self, x, y):
        p = 1 / (1 + np.exp(-np.clip(self.logit(x), -30, 30)))
        g = ((p - y) / len(y))[:, None]
        gw, gb = [], []
        for i in reversed(range(len(self.w))):
            gw.insert(0, self.x[i].T @ g)
            gb.insert(0, g.sum(0))
            g = (g @ self.w[i].T) * (self.x[i] > 0)
        self.step += 1
        for q, d, m, v in zip(self.w + self.b, gw + gb, self.m, self.v):
            m += 0.1 * (d - m)
            v += 0.001 * (d * d - v)
            q -= self.rate * (m / (1 - 0.9**self.step)) / (np.sqrt(v / (1 - 0.999**self.step)) + 1e-8)


def kept(net, turn, flip):
    """The network at this step as the file holds it, and the same read back."""
    c, s = np.cos(np.radians(turn)), np.sin(np.radians(turn))
    w, b = [q.copy() for q in net.w], [q.copy() for q in net.b]
    # picture (y down) -> the points' own plane
    w[0] = np.array([[c, -s], [-s, -c]]) @ w[0]
    w[-1], b[-1] = w[-1] * flip, b[-1] * flip
    units = b""
    for i in range(3):
        most = np.maximum(np.abs(w[i]).max(0), np.abs(b[i]))
        most[most == 0] = 1
        whole = np.vstack([w[i], b[i]]) / most
        byte = np.rint(whole * 127).astype(np.int8)
        units += byte.T.tobytes()  # unit by unit
        w[i], b[i] = byte[:-1] / 127, byte[-1] / 127
        w[i + 1] = w[i + 1] * most[:, None]
    last = np.append(w[3][:, 0], b[3]).astype("<f4")
    return units + last.tobytes(), (w, b)


def answer(net, p, turn, flip):
    """The kept network's side for points given in their own plane."""
    w, b = net
    c, s = np.cos(np.radians(turn)), np.sin(np.radians(turn))
    x = np.stack([c * p[:, 0] - s * p[:, 1], -(s * p[:, 0] + c * p[:, 1])], 1)
    for i in range(3):
        x = np.maximum(x @ w[i] + b[i], 0)
    return (x @ w[3] + b[3])[:, 0] * flip > 0


def main(out, seed=SEED, turn=TURN, flip=FLIP, width=WIDTH):
    x, y = spirals(600, 1)
    new, truth = spirals(1000, 2)
    net = Net([2, width, width, width, 1], 0.008, seed)
    # close together at first, when the most changes
    keep = sorted({round(STEPS * (i / (KEEP - 1)) ** 2.6) for i in range(KEEP)})
    body = struct.pack("<HH", len(keep), width)
    for step in range(STEPS + 1):
        if step in keep:
            data, small = kept(net, turn, flip)
            right = int(np.sum(answer(small, new, turn, flip) == truth))
            exact = int(np.sum((net.logit(new) > 0) == truth))
            body += struct.pack("<HH", step, right) + data
            print(f"step {step:>5}  right {right / 10:.1f}%  before rounding {exact / 10:.1f}%")
        if step < STEPS:
            net.rate = 0.008 * (0.5 + 0.5 * np.cos(np.pi * step / STEPS)) + 1e-4
            net.train(x, y)
    Path(out).write_bytes(body)
    print(f"{out}: {len(body):,} bytes")


if __name__ == "__main__":
    a = sys.argv[1:]
    here = Path(__file__).resolve().parents[2] / "public" / "relief.bin"
    main(a[0] if a else here, *(int(a[1]), float(a[2]), int(a[3])) if len(a) > 3 else ())
