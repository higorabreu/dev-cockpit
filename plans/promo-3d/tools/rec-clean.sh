#!/bin/bash
# Records a scene with the host's own Claude variables removed, so the fixture's Claude Code signs in
# only with the subscription token in VITAE_CLAUDE_OAUTH_TOKEN
# Usage: SCRATCH=<work dir with promo/ and media/> rec-clean.sh <scene>
set -euo pipefail
: "${SCRATCH:?set SCRATCH to the work directory}"
cd "$SCRATCH/promo/tools"
unset_args=()
for name in $(env | cut -d= -f1 | grep -E '^(CCR_|CLAUDE|ANTHROPIC_)'); do unset_args+=(-u "$name"); done
exec env "${unset_args[@]}" CLAUDE_CODE_OAUTH_TOKEN="$VITAE_CLAUDE_OAUTH_TOKEN" \
  PATH="/opt/node24/bin:$PATH" NODE_PATH="$(/opt/node24/bin/npm root -g)" DCK_REPO="${DCK_REPO:-$HOME/dev-cockpit}" \
  MEDIA_WORK="$SCRATCH/media" MEDIA_HOME=/home/ana SCREEN=1920x1080 DPR=1.5 CURSOR=0 \
  MEDIA_DBUS_PYTHON=/usr/bin/python3.12 ./run.sh "$1" record
