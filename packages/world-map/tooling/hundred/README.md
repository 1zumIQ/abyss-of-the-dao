# The hundredth storey

Run `packages/world-map/tooling/hundred/make.sh` from the repository root. An absolute output folder as its first
argument keeps the published AVIF untouched. The drawings before compression go to `.daoyuan/world-map/hundred`.

The paths in [paint.ts](paint.ts) are the original drawing. The pin near the bottom of
[7-56-28](../../src/ui/art/tiles/7-56-28.avif) sits at the foot of the square, below the lowest pendant.
[7-56-29](../../src/ui/art/tiles/7-56-29.avif) lends the roof tiles and the light and shade between the posts.
If the tower moves, register the [tip and outline](../../src/ui/art/hundred.ts) again.

The sheet holds two squares and a half. The upper one is the unlit room. In the next, red gives the time the
nearest [stroke](../../src/ui/life/hundred.ts) reaches each spot, green its falloff and blue the light cast by the lamp.
The same curves lead the stars while the map runs. The last half holds the fine light in the blue channel of
[the galaxy](../../src/ui/art/tiles/7-41-64.avif), just below the last curtain of sand.

To see the tell, then the whole reply, run these from the repository root.

```bash
pnpm exec tsx packages/world-map/testing/stage/stage.ts look map 1 1280x800x1 at=4.3,3364,9
pnpm exec tsx packages/world-map/testing/stage/stage.ts film hundred -1 11.65 1440x900x1
```
