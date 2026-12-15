#!/bin/bash
# Renders every shot of the full promo in the four versions, four at a time, then encodes each to a video-only mp4
C=/tmp/claude-0/s/171507044630/scratchpad/promo/comp; O=/tmp/claude-0/s/171507044630/scratchpad/promo/out/full
export NODE_PATH=$(/opt/node24/bin/npm root -g)
job() {
  shot=$1; ver=$2; fmt=${ver#*-}; lang=${ver%-*}
  rm -rf $O/$shot-$ver; LANG_PROMO=$lang /opt/node24/bin/node $C/render.cjs $shot $fmt $O/$shot-$ver >/dev/null 2>$O/$shot-$ver.log
  ffmpeg -v error -y -framerate 30 -i $O/$shot-$ver/%05d.png -c:v libx264 -preset medium -crf 15 -pix_fmt yuv420p $O/$shot-$ver.mp4
  echo "done $shot $ver $(ls $O/$shot-$ver | wc -l)"
}
export -f job; export C O
for s in review claude agent editor work themes f12 end title; do for v in en-h en-v pt-h pt-v; do echo "$s $v"; done; done | xargs -P 4 -L 1 bash -c 'job $0 $1'
echo all-done
