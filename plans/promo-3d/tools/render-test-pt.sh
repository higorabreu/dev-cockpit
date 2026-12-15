#!/bin/bash
set -e
C=/tmp/claude-0/s/171507044630/scratchpad/promo/comp; O=/tmp/claude-0/s/171507044630/scratchpad/promo/out
export LANG_PROMO=pt
export NODE_PATH=$(/opt/node24/bin/npm root -g)
for f in h v; do
  rm -rf $O/review-pt-$f; /opt/node24/bin/node $C/render.cjs review $f $O/review-pt-$f
  ffmpeg -v error -y -framerate 30 -i $O/review-pt-$f/%05d.png -ss 80.03 -t 14 -i $C/../music/Inspired.mp3 \
    -filter_complex "[1:a]afade=t=in:d=0.3,afade=t=out:st=12.8:d=1.2,loudnorm=I=-16:TP=-1.5[a]" -map 0:v -map "[a]" \
    -c:v libx264 -preset slow -crf 16 -pix_fmt yuv420p -c:a aac -b:a 192k -movflags +faststart $O/review-test-pt-$f.mp4
done
echo done
