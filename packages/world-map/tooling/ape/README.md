# A star for the young ape

From the repository root, with the workspace's Chromium and `avifenc`, run

```bash
packages/world-map/tooling/ape/make.sh
pnpm exec tsx packages/world-map/testing/stage/stage.ts look map 0 1200x1020x1 at=1778.12,1161.48,24
pnpm exec tsx packages/world-map/testing/stage/stage.ts film ape -7.6 12.38 1440x900x1
```

The original drawings are the paths in this folder. No model or external images are needed.
An absolute path after `make.sh` redirects the two AVIFs for comparison. The sheets before compression
go to `.daoyuan/world-map/ape`. The film in `.daoyuan/world-map/stage/ape.mp4` begins before the
three jumps. The tap is at 7.6 seconds in the film.

- [The young ape](cub.ts) lifts its heels, tucks one knee in the air, leans back to look up and finally
  cups both hands. [The face](face.ts) turns with the light. The last cell of `ape.avif` is the flake of
  rock that stays under the toes. The takeoff and landing frames meet at the same drawing at the top
  of each leap so the interpolation never reaches the next row of gestures.
- [The hand](hand.ts) and [fingers](fingers.ts) are drawn around the point where the index meets
  the thumb. On `ape-hand.avif` the last cell holds [the tracing](ink.ts) of the peaks in red and
  the exposed facets of the ore in green. The tracing uses the view above, with the toes at (600, 750).
  It stays fixed as the wrist turns behind it. The tiles themselves are unchanged.
- [The registration](../../src/ui/art/ape.ts) gives the fingertips and both positions of the cupped
  hands to the drawings and [the motion](../../src/ui/life/ape.ts). [The shader](../../src/ui/render/shaders/ape.ts)
  uses that one moving light for the finger pads and the face. The loose sparks use the map's stars.
