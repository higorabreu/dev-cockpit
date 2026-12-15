#!/bin/bash
# Renders the review scene in both languages and formats, then encodes each with the music
set -e
C=/tmp/claude-0/s/171507044630/scratchpad/promo/comp; O=/tmp/claude-0/s/171507044630/scratchpad/promo/out
export NODE_PATH=$(/opt/node24/bin/npm root -g)
rm -rf /tmp/claude-0/s/171507044630/scratchpad/promo/out/review-h /tmp/claude-0/s/171507044630/scratchpad/promo/out/review-v /tmp/claude-0/s/171507044630/scratchpad/promo/out/review-pt-h /tmp/claude-0/s/171507044630/scratchpad/promo/out/review-pt-v
/opt/node24/bin/node $C/render.cjs review h $O/review-h &
/opt/node24/bin/node $C/render.cjs review v $O/review-v &
LANG_PROMO=pt /opt/node24/bin/node $C/render.cjs review h $O/review-pt-h &
LANG_PROMO=pt /opt/node24/bin/node $C/render.cjs review v $O/review-pt-v &
wait
for d in h v pt-h pt-v; do
  ffmpeg -v error -y -framerate 30 -i $O/review-$d/%05d.png -ss 80.03 -t 11 -i $C/../music/Inspired.mp3 \
    -filter_complex "[1:a]afade=t=in:d=0.3,afade=t=out:st=9.8:d=1.2,loudnorm=I=-16:TP=-1.5[a]" -map 0:v -map "[a]" \
    -c:v libx264 -preset slow -crf 16 -pix_fmt yuv420p -c:a aac -b:a 192k -movflags +faststart $O/review-test-$d.mp4 &
done
wait
echo done
