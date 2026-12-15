# Estimates tempo and beat phase of a mono f32 track, then lists bar energy to pick an 11 s window
import sys, numpy as np
x = np.fromfile(sys.argv[1], dtype=np.float32); sr = 22050; hop = 220; fps = sr / hop
n = len(x) // hop
rms = np.sqrt((x[: n * hop].reshape(n, hop) ** 2).mean(1))
on = np.maximum(np.diff(rms, prepend=rms[0]), 0)
on = on - on.mean()
ac = np.correlate(on, on, 'full')[len(on) - 1:]
lags = np.arange(len(ac)) / fps
valid = (lags > 60 / 160) & (lags < 60 / 80)
lag = lags[valid][np.argmax(ac[valid])]
bpm = 60 / lag
period = 60 / bpm
scores = [sum(on[int(round(p + k * period * fps))] for k in range(int((n - p) / (period * fps)) - 1)) for p in range(int(period * fps))]
phase = int(np.argmax(scores)) / fps
print(f'bpm {bpm:.2f} phase {phase:.3f}')
bar = period * 4
energies = []
for b in range(int((n / fps - phase) / bar)):
    t0 = phase + b * bar
    energies.append((t0, rms[int(t0 * fps): int((t0 + bar) * fps)].mean()))
print(' '.join(f'{t:.1f}:{e:.2f}' for t, e in energies))
