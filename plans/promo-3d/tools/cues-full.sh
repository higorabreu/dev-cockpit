#!/bin/bash
# Sound cues of every shot in the four versions, merged into one timeline per version
C=/tmp/claude-0/s/171507044630/scratchpad/promo/comp; O=/tmp/claude-0/s/171507044630/scratchpad/promo/out/full/cues
mkdir -p $O
export NODE_PATH=$(/opt/node24/bin/npm root -g)
for v in en-h en-v pt-h pt-v; do
  for s in title f12 claude agent review editor work themes end; do
    LANG_PROMO=${v%-*} FMT=${v#*-} nice /opt/node24/bin/node $C/cues.cjs $s $O/$s-$v.json
  done
  python3 /tmp/claude-0/s/171507044630/scratchpad/promo/tools/merge-cues.py $O/all-$v.json \
    title:0:$O/title-$v.json f12:2.0:$O/f12-$v.json claude:5.5:$O/claude-$v.json agent:11.0:$O/agent-$v.json \
    review:14.5:$O/review-$v.json editor:28.6:$O/editor-$v.json work:34.1:$O/work-$v.json themes:39.6:$O/themes-$v.json \
    end:44.1:$O/end-$v.json
done
