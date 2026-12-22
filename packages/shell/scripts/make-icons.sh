#!/bin/sh
# Generates the PNGs from the SVGs in assets (needs rsvg-convert, from librsvg): `sh scripts/make-icons.sh`
set -e
cd "$(dirname "$0")/../assets"
draw() { rsvg-convert -w "$2" -h "$2" "$1" -o "$3"; }
for s in 48 128 256 512; do
  draw app-icon.svg "$s" "app-$s.png"
done
# Below 40 px the microphone and the visor rail turn to noise, so each of those sizes has its own drawing
for s in 16 24 32; do
  draw "app-icon-$s.svg" "$s" "app-$s.png"
done
draw tray-icon.svg 24 icon.png
draw tray-icon.svg 48 icon@2x.png
