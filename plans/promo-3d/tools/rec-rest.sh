#!/bin/bash
# Records the remaining Claude scenes; restores the fixture after each review-send
S=/tmp/claude-0/s/171507044630/scratchpad
R=/home/ana/projects/acme-api
restore() { for d in src test; do rm -rf "$R/$d"; cp -r "$S/promo/fixture-backup/$d" "$R/$d"; done; }
for scene in promoClaudePt promoReviewSend promoReviewSendPt; do
  timeout 900 "$S/promo/tools/rec-clean.sh" "$scene" > "$S/media/logs/rec-$scene.txt" 2>&1
  echo "$scene exit $?"
  case $scene in promoReviewSend*) restore; echo restored;; esac
done
