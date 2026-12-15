# Builds the effects track from recorded CC0 sounds (Freesound): mouse click, Apple keyboard, two soft whooshes
import sys, json, wave, numpy as np
cues = json.load(open(sys.argv[1])); out = sys.argv[2]; src = sys.argv[3]
SR = 48000
rng = np.random.default_rng(11)

def load(name):
    w = wave.open(f'{src}/{name}.wav'); ch = w.getnchannels()
    x = np.frombuffer(w.readframes(w.getnframes()), np.int16).reshape(-1, ch).astype(float) / 32768
    return x if ch == 2 else np.repeat(x, 2, axis=1)

def cut(x, start, end, fade=0.02):
    seg = x[int(start * SR): int(end * SR)].copy()
    f = int(fade * SR); seg[-f:] *= np.linspace(1, 0, f)[:, None]
    seg[:48] *= np.linspace(0, 1, 48)[:, None]
    return seg

def db(v): return 10 ** (v / 20)
def norm(seg, peak_db): return seg * db(peak_db) / (np.abs(seg).max() + 1e-9)

click = norm(cut(load('click'), 0.375, 0.62), -9)
# one whoosh per camera move: (file, cut start, cut end, loudest point inside the cut, peak dB)
WHOOSHES = {'reveal': ('w369698', 2.6, 5.6, 1.50, -14), 'pull': ('w877977', 0.0, 2.0, 0.65, -18)}
def soften(seg, cutoff=4500):
    # a gentle low pass so the air sounds smooth rather than sharp
    spec = np.fft.rfft(seg, axis=0); fq = np.fft.rfftfreq(len(seg), 1 / SR)
    spec *= (1 / np.sqrt(1 + (fq / cutoff) ** 4))[:, None]
    return np.fft.irfft(spec, n=len(seg), axis=0)
whooshes = {k: (norm(soften(cut(load(f), a, b, 0.5)), peak), at) for k, (f, a, b, at, peak) in WHOOSHES.items()}
typing = load('typing')
# keystrokes: onsets of the Apple keyboard take, skipping the loudest thumps and the faintest taps
onsets = [1.120, 1.285, 1.870, 1.950, 2.445, 2.815, 4.320, 4.440, 4.845, 5.410, 5.530, 6.020, 6.775, 7.155, 9.730,
          9.890, 10.455, 11.505, 11.790, 11.885, 12.325, 13.100, 13.460, 14.140, 16.160, 16.770, 16.855]
keys = [norm(cut(typing, t - 0.004, t + 0.11, 0.04), -21) for t in onsets]

n = int(cues['duration'] * SR)
mix = np.zeros((n + SR, 2))
def place(seg, t):
    i = max(0, int(t * SR)); end = min(len(mix), i + len(seg)); mix[i:end] += seg[: end - i]

for c in cues['cues']:
    if c['kind'] == 'click': place(click, c['t'] - 0.012)
    elif c['kind'] == 'key': place(keys[rng.integers(len(keys))] * db(rng.uniform(-2.5, 1)) * c.get('gain', 1), c['t'] + rng.uniform(-0.01, 0.01))
    elif c['kind'] == 'whoosh':
        seg, at = whooshes[c['name']]
        place(seg * c.get('gain', 1), c['t'] - at)
# Optional air: soft noise whose loudness and brightness follow the camera speed, so it moves with the picture
if len(sys.argv) > 4 and sys.argv[4] == 'air':
    speed = np.array(cues['motion'])
    k = np.ones(15) / 15
    speed = np.convolve(np.pad(speed, 7, mode='edge'), k, 'valid')
    # every real move reaches the same level; slow drifts stay silent
    gate = speed > 1.2
    def runs(mask):
        edges = np.flatnonzero(np.diff(np.r_[0, mask.astype(int), 0]))
        return list(zip(edges[::2], edges[1::2]))
    for a, b in runs(~gate):  # join moves separated by a short pause
        if a > 0 and b < len(gate) and b - a < 25: gate[a:b] = True
    for a, b in runs(gate):  # a brief flick is not a move
        if b - a < 20: gate[a:b] = False
    target = gate.astype(float)
    # quick to rise, slow to fade, so the air settles after the camera stops instead of cutting off
    level = np.zeros_like(target)
    rise, fall = 1 - np.exp(-0.01 / 0.1), 1 - np.exp(-0.01 / 0.35)
    for i in range(1, len(target)):
        level[i] = level[i - 1] + (target[i] - level[i - 1]) * (rise if target[i] > level[i - 1] else fall)
    frame, hop = 2048, 480  # hop of 10 ms matches the speed samples
    total = len(speed) * hop
    noise = rng.standard_normal(total + frame)
    air = np.zeros(total + frame)
    win = np.hanning(frame); fq = np.fft.rfftfreq(frame, 1 / SR)
    pink = 1 / np.sqrt(np.maximum(fq, 20))
    for i in range(len(speed)):
        a = i * hop
        cutoff = 600 + 2600 * level[i]
        shape = pink * (1 / np.sqrt(1 + (fq / cutoff) ** 4)) * (1 - 1 / np.sqrt(1 + (fq / 250) ** 4))
        air[a:a + frame] += np.fft.irfft(np.fft.rfft(noise[a:a + frame] * win) * shape) * win * level[i]
    air = air[:total] / (np.abs(air).max() + 1e-9) * db(-40)
    m = min(len(air), n)
    mix[:m, 0] += air[:m]; mix[:m, 1] += np.roll(air, 240)[:m]
mix = mix[:n]
pcm = (np.clip(mix, -1, 1) * 32767).astype(np.int16)
with wave.open(out, 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
print('peak dBFS', round(20 * np.log10(np.abs(mix).max() + 1e-9), 1))
