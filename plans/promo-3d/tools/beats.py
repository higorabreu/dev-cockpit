import sys, numpy as np
x = np.fromfile(sys.argv[1], dtype=np.float32); sr = 22050
hop = 220  # ~100 Hz
n = len(x) // hop
frames = x[: n * hop].reshape(n, hop)
rms = np.sqrt((frames ** 2).mean(1))
# spectral-flux-like onset from rms derivative
on = np.maximum(np.diff(rms, prepend=rms[0]), 0)
period = 60 / 119.99
fps = sr / hop
best = max(range(int(period * fps)), key=lambda p: on[p::1][:].reshape(-1)[0:0].sum() if False else sum(on[int(round(p + k * period * fps))] for k in range(int((n - p) / (period * fps)) - 1)))
phase = best / fps
print('beat phase s', round(phase, 3))
# energy per bar (4 beats)
bar = period * 4
for b in range(int((n / fps - phase) / bar)):
    t0 = phase + b * bar
    seg = rms[int(t0 * fps): int((t0 + bar) * fps)]
    print(f'bar {b:3d} t={t0:6.2f} rms={seg.mean():.3f}')
