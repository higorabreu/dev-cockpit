#!/bin/bash
# Sound cues of every shot in the four versions, merged into one timeline per version
C=/tmp/claude-0/s/171507044630/scratchpad/promo/comp; O=/tmp/claude-0/s/171507044630/scratchpad/promo/out/full/cues
mkdir -p $O
export NODE_PATH=$(/opt/node24/bin/npm root -g)
for v in en-h en-v pt-h pt-v; do
  for s in title f12 agent review editor work themes end; do
    LANG_PROMO=${v%-*} FMT=${v#*-} nice /opt/node24/bin/node $C/cues.cjs $s $O/$s-$v.json
  done
  python3 /tmp/claude-0/s/171507044630/scratchpad/promo/tools/merge-cues.py $O/all-$v.json \
    title:0:$O/title-$v.json f12:2.0:$O/f12-$v.json agent:5.5:$O/agent-$v.json review:11.0:$O/review-$v.json \
    editor:21.5:$O/editor-$v.json work:27.0:$O/work-$v.json themes:32.5:$O/themes-$v.json end:37.0:$O/end-$v.json
done
