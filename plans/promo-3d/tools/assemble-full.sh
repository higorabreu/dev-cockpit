#!/bin/bash
# Joins the shots with half-second dissolves, builds the effects track and mixes the music for one version (en-h, pt-v, ...)
set -e
P=/tmp/claude-0/s/171507044630/scratchpad/promo; O=$P/out/full; v=$1
in=""; for s in title f12 claude agent review editor work themes end; do in="$in -i $O/$s-$v.mp4"; done
ffmpeg -v error -y $in -filter_complex "[0][1]xfade=transition=fade:duration=0.5:offset=2.0[a1];[a1][2]xfade=transition=fade:duration=0.5:offset=5.5[a2];[a2][3]xfade=transition=fade:duration=0.5:offset=11.0[a3];[a3][4]xfade=transition=fade:duration=0.5:offset=14.5[a4];[a4][5]xfade=transition=fade:duration=0.5:offset=28.6[a5];[a5][6]xfade=transition=fade:duration=0.5:offset=34.1[a6];[a6][7]xfade=transition=fade:duration=0.5:offset=39.6[a7];[a7][8]xfade=transition=fade:duration=0.5:offset=44.1,format=yuv420p[v]" -map "[v]" -c:v libx264 -preset slow -crf 16 $O/video-$v.mp4
python3 -I $P/tools/sfx2.py $O/cues/all-$v.json $O/sfx-$v.wav $P/sfx/src
ffmpeg -v error -y -i $O/video-$v.mp4 -i $O/sfx-$v.wav -ss 0.05 -t 48.1 -i $P/music/lofi/l581829.mp3 -filter_complex \
  "[1:a]volume=6dB[s];[2:a]volume=-13dB,afade=t=in:d=0.6,afade=t=out:st=45.9:d=2[m];[s][m]amix=inputs=2:normalize=0,alimiter=limit=0.89[a]" \
  -map 0:v -map "[a]" -c:v copy -c:a aac -b:a 192k -t 48.1 -movflags +faststart $O/promo-$v.mp4
echo "built promo-$v.mp4"
