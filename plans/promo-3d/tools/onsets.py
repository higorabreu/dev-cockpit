# Lists transients (time, peak) in a wav, to cut single clicks and keystrokes out of a recording
import sys, wave, numpy as np
w = wave.open(sys.argv[1]); sr = w.getframerate(); ch = w.getnchannels()
x = np.frombuffer(w.readframes(w.getnframes()), np.int16).reshape(-1, ch).mean(1) / 32768
hop = int(sr * 0.005); n = len(x) // hop
e = np.sqrt((x[: n * hop].reshape(n, hop) ** 2).mean(1))
thr = float(sys.argv[2]) if len(sys.argv) > 2 else 0.02
last = -1
out = []
for i in range(1, n):
    if e[i] > thr and e[i] > 3 * e[i - 1] and (i - last) * 0.005 > 0.06:
        out.append((i * 0.005, e[i: i + 10].max())); last = i
print(len(out)); print(' '.join(f'{t:.3f}:{p:.3f}' for t, p in out[:60]))
