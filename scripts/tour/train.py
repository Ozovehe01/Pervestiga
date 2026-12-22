import numpy as np

def spirals(n, seed):
    r = np.random.default_rng(seed)
    t = np.sqrt(r.random(n)) * 3 * np.pi
    side = r.integers(0, 2, n)
    a = t + side * np.pi
    p = np.stack([np.cos(a), np.sin(a)], 1) * t[:, None] / (3 * np.pi)
    return p + r.normal(0, 0.02, p.shape), side

class Net:
    def __init__(self, sizes, lr, seed=0):
        r = np.random.default_rng(seed)
        self.w = [r.normal(0, np.sqrt(2 / a), (a, b)) for a, b in zip(sizes, sizes[1:])]
        self.b = [np.zeros(b) for b in sizes[1:]]
        self.lr, self.step = lr, 0
        self.m = [np.zeros_like(p) for p in self.w + self.b]
        self.v = [np.zeros_like(p) for p in self.w + self.b]

    def forward(self, x):
        self.x = [x]
        for i, (w, b) in enumerate(zip(self.w, self.b)):
            x = x @ w + b
            if i < len(self.w) - 1:
                x = np.maximum(x, 0)
            self.x.append(x)
        return 1 / (1 + np.exp(-np.clip(x[:, 0], -30, 30)))

    def train(self, x, y):
        p = self.forward(x)
        loss = -np.mean(y * np.log(p + 1e-9) + (1 - y) * np.log(1 - p + 1e-9))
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
            q -= self.lr * (m / (1 - 0.9 ** self.step)) / (np.sqrt(v / (1 - 0.999 ** self.step)) + 1e-8)
        return loss

sizes, lr = [32, 32, 32], 0.01          # the attempt: change one thing, run again

x, y = spirals(400, seed=1)
new, truth = spirals(1000, seed=2)      # points it never trains on
net = Net([2, *sizes, 1], lr)
for step in range(1200):
    loss = net.train(x, y)
accuracy = np.mean((net.forward(new) > 0.5) == truth)
print(f"right on {accuracy:.1%} of 1,000 new points")
