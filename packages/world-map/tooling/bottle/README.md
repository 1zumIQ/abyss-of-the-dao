# The drift bottle off 蓬莱仙岛

With the [originals](../README.md#originals) present, run these from the repository root.
The first command makes all three AVIFs. Give it an absolute output directory to inspect them separately.
No painter is called. Intermediate PNGs go to `.daoyuan/world-map/bottle`.

```bash
packages/world-map/tooling/bottle/make.sh
pnpm exec tsx packages/world-map/testing/stage/stage.ts look map 0 1380x910x1 at=5625,-92,12.5
pnpm exec tsx packages/world-map/testing/stage/stage.ts look bottle 1.6 2.98 5.45 7.5 9.1 10.3 11.8 1280x800x1
pnpm exec tsx packages/world-map/testing/stage/stage.ts film bottle 0 14.74 1280x800x1
```

## The two tracings

The [guides](../README.md#originals) (`originals/bottle/before`) are views of the map. `island` showed the roof tiles, light and
colour at (5593, −31) with 4.6 pixels per 亿里. `steps` showed the bend in the path at (5605, −82.5) with 42.
The first cottage fitted the path but left half a tree out of focus. `ledge` showed that join at
(5608.5, −85.8) with 24.8. The [second painting](../README.md#originals) (`originals/bottle/shore.webp`) carries the strokes
of the first all the way down the trunk to the rock. The [prompts](paintings.toml) record which guide went where.

[The packer](paint.ts) registers the two paintings by their [bounds](../../src/ui/art/bottle.ts).
The finer one keeps the lattice, the eaves and the near end of the flowering bough. The wider one gives
way to the waterfall and the sea before the foam. `bottle-house` is a copy as fine as the
tiles. They stay intact.

## What moves

- `bottle-glass` holds the vial and the cork. The glass thins over the folded paper. Its open lip and the
  packet use the same axis, even through the recoil. The [shader](../../src/ui/render/shaders/bottle.ts)
  draws both pieces across one waterline and breaks up the reflection below it.
- The original of the crane is the [drawing in folds](../../src/ui/render/bottle.ts). The near and far wing
  turn about the same crease. A vermilion seal turns with the paper. The [flight](../../src/ui/life/bottle.ts)
  is measured from the bottle to the bottom fold where it touches the sill.
- `bottle-answer` holds the light and the branch in separate cells. Blue paper between the mullions takes
  the light of the drawn oil lamp. White petals and olive leaves in front of the mist hide the passing wing.
  Trace these again if the window or the tree moves.
