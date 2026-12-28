# The carp of 青音湖

From the repository root, run `packages/world-map/tooling/moons/make.sh` to make `moons-carp.avif`. It takes the
workspace's Chromium and `avifenc`. An optional destination folder is relative to `packages/world-map/tooling`.

`paint.ts` draws the whole sheet from paths and seeded strokes. The top band runs from the lips to the root of the
tail and from the back round the flank to the belly. The smaller the girth, the fewer scales fit round it.
Below that are the dorsal, paired and tail fins. The thin membrane between their rays lets the lake through.
The painter and the shader both take the rectangles from `CARP_SHEET`.

The fish takes its copper from the bell hall and the green under its chin from the shallows. The brightest marks
on the scales move with the light. They belong to the shader, so the same scale changes as the fish rolls.
The moons and all the water are drawn in the map itself.

The [stage](../../testing/stage/stage.ts) starts with eight moons. To see the last stroke, the still surface
with nine reflections, the leap and the water afterwards, run this from the repository root.

```bash
pnpm exec tsx packages/world-map/testing/stage/stage.ts look moons 0.4 1.9 3.9 5.4 7.2 1440x900x1 at=-453,-686,7
```
