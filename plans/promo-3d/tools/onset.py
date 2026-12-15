# Prints the frames around a time where the picture changes the most, to align events with the footage
import sys, numpy as np, subprocess
src, t = sys.argv[1], float(sys.argv[2])
raw = subprocess.run(['ffmpeg', '-v', 'error', '-ss', str(max(0, t - 0.6)), '-t', '1.6', '-i', src, '-vf', 'scale=192:108,format=gray', '-f', 'rawvideo', '-'], capture_output=True).stdout
f = np.frombuffer(raw, np.uint8).reshape(-1, 108, 192).astype(float)
d = np.abs(np.diff(f, axis=0)).mean(axis=(1, 2))
for i, v in enumerate(d):
    if v > 0.3: print(f'{max(0, t - 0.6) + (i + 1) / 30:.3f} {v:.2f}')
