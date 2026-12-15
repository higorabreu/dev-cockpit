#!/bin/bash
# Re-renders the opening move (1.1 to 2.8 s) in place for the four versions
set -e
C=/tmp/claude-0/s/171507044630/scratchpad/promo/comp; O=/tmp/claude-0/s/171507044630/scratchpad/promo/out
export NODE_PATH=$(/opt/node24/bin/npm root -g)
/opt/node24/bin/node $C/render.cjs review h $O/review-h 1.1 2.8 &
/opt/node24/bin/node $C/render.cjs review v $O/review-v 1.1 2.8 &
LANG_PROMO=pt /opt/node24/bin/node $C/render.cjs review h $O/review-pt-h 1.1 2.8 &
LANG_PROMO=pt /opt/node24/bin/node $C/render.cjs review v $O/review-pt-v 1.1 2.8 &
wait
for d in h v pt-h pt-v; do
  ffmpeg -v error -y -framerate 30 -i $O/review-$d/%05d.png -c:v libx264 -preset slow -crf 16 -pix_fmt yuv420p -movflags +faststart $O/review-video-$d.mp4 &
done
wait
echo done
