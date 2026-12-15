# python3 merge-cues.py out.json shot:start:cues.json ... : one timeline of sound cues and camera motion for the whole promo
import sys, json
out, parts = sys.argv[1], sys.argv[2:]
TRANSITIONS = []
cues, motion, end = [], [], 0.0
for part in parts:
    name, start, path = part.split(':')
    start = float(start)
    data = json.load(open(path))
    if start > 0: TRANSITIONS.append(start)
    end = max(end, start + data['duration'])
    for c in data['cues']:
        cues.append({**c, 't': c['t'] + start})
    i0 = round(start / 0.01)
    need = i0 + len(data['motion'])
    motion += [0.0] * max(0, need - len(motion))
    # during a crossfade both shots move on screen, so the louder motion wins
    for i, m in enumerate(data['motion']):
        motion[i0 + i] = max(motion[i0 + i], m)
# each dissolve between shots counts as a movement too, so it gets the same soft air as a camera move
for start in TRANSITIONS:
    for i in range(round(start / 0.01), round((start + 0.5) / 0.01)):
        if i < len(motion): motion[i] = max(motion[i], 2.0)
json.dump({'duration': end, 'cues': sorted(cues, key=lambda c: c['t']), 'motion': motion[: round(end / 0.01)]}, open(out, 'w'))
print('cues', len(cues), 'duration', end)
