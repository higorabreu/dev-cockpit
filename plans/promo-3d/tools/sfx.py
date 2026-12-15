# Synthesizes a quiet sound effects track from cues.json: whooshes, swish, clicks, pop, keys. Writes a 48 kHz stereo WAV
import sys, json, wave, numpy as np
cues = json.load(open(sys.argv[1])); out = sys.argv[2]
SR = 48000
rng = np.random.default_rng(7)
n = int(cues['duration'] * SR) + SR
mix = np.zeros((n, 2))

def db(x): return 10 ** (x / 20)

def bandnoise(length, lo, hi, sweep=None):
    # noise shaped in short frames by a band that can move over time (lo/hi as start and end pairs)
    frame = 1024; hop = 512
    total = int(length * SR)
    noise = rng.standard_normal(total + frame)
    out = np.zeros(total + frame)
    win = np.hanning(frame)
    freqs = np.fft.rfftfreq(frame, 1 / SR)
    for i, start in enumerate(range(0, total, hop)):
        k = start / max(1, total)
        a = lo[0] + (lo[1] - lo[0]) * k
        b = hi[0] + (hi[1] - hi[0]) * k
        spec = np.fft.rfft(noise[start:start + frame] * win)
        centre = np.sqrt(a * b); width = np.log(b / a)
        mask = np.exp(-0.5 * (np.log(np.maximum(freqs, 1) / centre) / (width / 2)) ** 2)
        out[start:start + frame] += np.fft.irfft(spec * mask) * win
    out = out[:total]
    return out / (np.abs(out).max() + 1e-9)

def place(sig, t, gain, pan=0.0):
    i = int(t * SR)
    sig = sig * gain
    left = sig * np.sqrt((1 - pan) / 2); right = sig * np.sqrt((1 + pan) / 2)
    end = min(n, i + len(sig))
    mix[i:end, 0] += left[: end - i]; mix[i:end, 1] += right[: end - i]

def env(length, attack, curve=2.0):
    total = int(length * SR); x = np.linspace(0, 1, total)
    a = attack / length
    return np.where(x < a, (x / a) ** curve, ((1 - x) / (1 - a)) ** curve)

def whoosh(c):
    length = c.get('len', 1.2)
    sig = bandnoise(length, (250, 700), (900, 2600)) * env(length, length * 0.55, 1.6)
    # a slow left to right drift so the move feels like it passes
    i = int(c['t'] * SR); total = len(sig); pan = np.linspace(-0.35, 0.35, total)
    g = db(-26) * c.get('gain', 1)
    end = min(n, i + total)
    mix[i:end, 0] += (sig * g * np.sqrt((1 - pan) / 2))[: end - i]
    mix[i:end, 1] += (sig * g * np.sqrt((1 + pan) / 2))[: end - i]

def swish(c):
    length = 0.28
    place(bandnoise(length, (900, 1800), (3000, 6000)) * env(length, 0.07, 1.5), c['t'] - 0.05, db(-30))

def click(c):
    t = np.arange(int(0.05 * SR)) / SR
    tick = np.sin(2 * np.pi * 2600 * t) * np.exp(-t / 0.004)
    body = np.sin(2 * np.pi * 180 * t) * np.exp(-t / 0.012) * 0.6
    burst = rng.standard_normal(len(t)) * np.exp(-t / 0.0015) * 0.5
    place(tick + body + burst, c['t'], db(-20), 0.15)

def pop(c):
    t = np.arange(int(0.12 * SR)) / SR
    f = 700 + 500 * np.exp(-t / 0.02)
    sig = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.03) * np.minimum(1, t / 0.003)
    place(sig, c['t'], db(-30))

def key(c):
    t = np.arange(int(0.03 * SR)) / SR
    pitch = rng.uniform(1700, 2600)
    sig = (np.sin(2 * np.pi * pitch * t) * np.exp(-t / 0.003) + rng.standard_normal(len(t)) * np.exp(-t / 0.001) * 0.4)
    place(sig, c['t'] + rng.uniform(-0.008, 0.008), db(-34 + rng.uniform(-2, 2)), rng.uniform(-0.2, 0.2))

for c in cues['cues']:
    {'whoosh': whoosh, 'swish': swish, 'click': click, 'pop': pop, 'key': key}[c['kind']](c)

# a short, quiet room so the sounds do not feel dry
ir = rng.standard_normal(int(0.25 * SR)) * np.exp(-np.arange(int(0.25 * SR)) / (0.05 * SR)) * 0.02
for ch in range(2):
    mix[:, ch] += np.convolve(mix[:, ch], ir)[:n]
mix = mix[: int(cues['duration'] * SR)]
peak = np.abs(mix).max()
mix *= db(-4) / peak
pcm = (mix * 32767).astype(np.int16)
with wave.open(out, 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
print('peak dBFS', round(20 * np.log10(np.abs(mix).max() + 1e-9), 1))
