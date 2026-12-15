# Promo video handoff

State of the 3D promo for dck (48.1 s, en/pt x 16:9/9:16). Everything was built in a
session scratchpad; this folder carries the sources so a later session can continue.

## Layout

- `final/`: the four 48.1 s videos with real Claude Code (`promo-completo-<lang>-<format>.mp4`).
- `comp/`: the Three.js compositor (`scene.js`, `shots.js`, `render.cjs`, cards, fonts). The footage
  frames are not committed, only each shot's `footage/<dir>/events.json`.
- `media/raw/`: the raw screen recordings per scene; `media/events/`: the glide and click logs.
- `media/bin/claude`: the fixture's Claude Code wrapper, with `CLAUDE_CODE_OAUTH_TOKEN` in its pass list.
- `tools/`: the patched recording harness (`drive.cjs`, `scenes.cjs`, `run.sh`) and the render, cue and
  assembly scripts. `sfx/src`, `music/lofi`: the CC0 sounds and music. `out/full/`: rendered shots and cues,
  so the videos can be reassembled without rendering again.
- `signup.pristine.js`: restores the fixture after the editor scene.

The scripts use the old work directory `/tmp/claude-0/s/171507044630/scratchpad` (with `promo/` and
`media/` under it). Copy this folder to `<work>/promo`, `media/` to `<work>/media`, and replace that prefix
in `tools/` with the new work directory.

## Current cut

- Shots, in order, with global starts (0.5 s dissolves between them): title 0, f12 2.0, claude 5.5,
  agent 11.0, review 14.5, editor 28.6, work 34.1, themes 39.6, end 44.1; total 48.1.
- f12 drops the cockpit of the claude footage, so it flows into the next shot.
- claude: hold menu, Agent, "Start Claude"; Claude Code opens and answers what `src/signup.js` checks.
- agent: only "Your agent needs you?" (the "Many sessions at once." half was dropped).
- review: from the review-send recordings; after the comment it clicks "Send to agent", Claude reads the
  comments file and changes `MIN_PASSWORD` from 12 to 10, and the review diff updates. The footage
  `events.json` carries an added `fixed` event (enter + 4.75 s en, + 4.05 s pt) marking that edit.
- Sound: real CC0 click and keystrokes (`sfx/src`), F12 key press, music "Tape No. R-S 5" by Dwy
  (Freesound 581829, CC0, no credit needed) at -30 LUFS with a 2 s fade out. NO camera motion sound
  (the user removed it): run `tools/sfx2.py` without the `air` argument. Measured I -28 LUFS, peak -1.2 dBFS.
- The vertical format reads only `xV`/`yV` once any camera key of a shot has one: give every key both.

## Claude Code sign-in (found the hard way)

- A Console API key with only promotional credit works for `claude -p` (billed as Agent SDK) but the
  interactive UI answers "Credit balance too low". Use the user's subscription token instead
  (`claude setup-token`), stored as the environment variable `VITAE_CLAUDE_OAUTH_TOKEN` and passed to the
  fixture as `CLAUDE_CODE_OAUTH_TOKEN` by `tools/rec-clean.sh`.
- The warning "Both CCR_OAUTH_TOKEN_FILE and ANTHROPIC_API_KEY set" appears inside any cloud session, even
  with a clean environment; it is not the cause of the failure.
- Test before recording: start the wrapper in tmux in `/home/ana/projects/acme-api`, ask "reply with the
  single word ok" and check that it answers.

## How to run

- Recording: `scripts/media` in the repo is the harness; run its setup, then `tools/rec-clean.sh <scene>`
  (or `tools/run.sh` with MEDIA_WORK, MEDIA_HOME=/home/ana, SCREEN=1920x1080, DPR=1.5, CURSOR=0).
  Notifications need `apt-get install -y libnotify4`. After setup, add `CLAUDE_CODE_OAUTH_TOKEN` to the
  pass list of the generated `media/bin/claude` (or copy `media/bin/claude` from here).
- Footage: `ffmpeg -i raw/<scene>.mp4 -q:v 2 comp/footage/<dir>/%04d.jpg` plus the scene's events JSON
  as `events.json` (footage time = event time + 0.86 s).
- Compositor: `comp/` (Three.js, `npm install` for three 0.170). `node render.cjs <shot> <h|v> <outdir>`
  with `LANG_PROMO=pt` for Portuguese; `tools/render-full.sh` renders all shots in four versions;
  `tools/cues-full.sh` builds the sound cues; `tools/assemble-full.sh <en-h|en-v|pt-h|pt-v>` joins,
  mixes and writes `out/full/promo-<v>.mp4`. Update the starts in both scripts when durations change.
