#!/bin/bash
# Enlargements and masks used to trace the original drawings. Run from tooling, e.g. studies/details.sh shed cranes
set -euo pipefail
cd "$(dirname "$0")/.."
art=../src/ui/art
for scene in "${@:?Give the name of a scene}"; do
  out="../../../.daoyuan/world-map/studies/$scene"
  mkdir -p "$out"
  case "$scene" in
    tenth)
      magick "$art/tiles/7-56-62.avif" -crop 256x272+484+136 +repage -resize 500% "$out/roof.png"
      ;;
    shed)
      magick originals/shed/before/bank.webp -crop 950x318+128+278 +repage "$out/bank.png"
      magick originals/shed/before/pool.webp -crop 925x440+237+211 +repage "$out/pool.png"
      magick "$art/fronts/biyu.avif" -resize 1120x1120 -crop 1120x600+0+180 +repage "$out/front.png"
      magick "$art/motion/biyu.avif" -channel B -separate +channel -resize 1120x3360 \
        -crop 1120x600+0+180 +repage -negate -level 50%,90% "$out/wet.png"
      ;;
    hundred)
      # Cut off the shared rim before joining the two levels of the tower.
      magick \( "$art/tiles/7-56-28.avif" -crop 460x436+440+600 +repage \) \
        \( "$art/tiles/7-56-29.avif" -crop 460x410+440+12 +repage \) -append -resize 150% "$out/tip.png"
      magick "$art/tiles/7-56-29.avif" -crop 304x448+520+0 +repage -resize 300% "$out/eaves.png"
      ;;
    falling-isle)
      sheet="$art/cutouts/suiceng.avif"
      magick "$sheet" -crop 440x248+3+843 +repage -background '#4d6380' -alpha remove -resize 210% "$out/paving.png"
      magick "$sheet" -crop 520x368+3+469 +repage -background '#435b7b' -alpha remove -resize 190% "$out/cliff.png"
      magick "$sheet" -crop 160x133+52+103 +repage -background '#435b7b' -alpha remove -resize 500% "$out/spire.png"
      ;;
    falls)
      magick "$art/tiles/7-47-66.avif" -crop 400x471+110+476 +repage -resize 200% "$out/fork.png"
      magick "$art/fronts/kunlun.avif" -crop 512x460+1349+1569 +repage "$out/front.png"
      ;;
    cranes)
      magick originals/cranes/before/bridge.webp -crop 900x338+230+315 +repage -resize 165% "$out/rail.png"
      magick "$art/fronts/xinglingu.avif" -crop 705x428+361+1070 +repage -resize 1344x816 "$out/fronts.png"
      ;;
    bargain)
      magick "$art/tiles/7-56-63.avif" -crop 1024x512+12+12 +repage -resize 200% "$out/shops.png"
      ;;
    bottle)
      magick originals/bottle/house.webp -crop 272x196+780+450 +repage -scale 400% "$out/panes.png"
      magick originals/bottle/shore.webp -crop 180x136+676+388 +repage -scale 500% "$out/light.png"
      ;;
    skiff)
      magick originals/skiff/before/ridge.webp -crop 740x236+287+297 +repage -resize 200% "$out/ridge.png"
      magick "$art/cutouts/jiankang.avif" -crop 204x204+935+245 +repage -background '#c7ac88' -alpha remove -resize 200% "$out/boats.png"
      magick "$art/cutouts/jiankang.avif" -crop 168x120+299+1495 +repage -background '#c7ac88' -alpha remove -resize 300% "$out/oars.png"
      ;;
    caravan)
      magick "$art/wonders/city.avif" -crop 1280x183+0+839 +repage -background '#dab887' -alpha remove "$out/steps.png"
      ;;
    *) echo "No detail studies for $scene" >&2; exit 1 ;;
  esac
done
