# The cleft waterfall at Kunlun

The originals are the [published tile](../../src/ui/art/tiles/7-47-66.avif) and the paths in
[paint.ts](paint.ts). The [tracing](../../src/ui/art/falls.ts) puts the cut at the origin. In the
tile, the bright strands divide over a small spur. The drawing continues the strata from the cliff
to the east, adds a wet bevel at that fork and lets the foot of the cliff disappear into mist.
The mask widens below the spur to take in the outer strands and stops above the nearest pine.

Run from the repository root. An optional absolute output directory keeps the trial separate from the map.

```bash
packages/world-map/tooling/falls/make.sh
```

Only the exposed rock and still water go into `falls.webp`. The [shader](../../src/ui/render/shaders/falls.ts)
draws the edge of the sword, the two ends of the fall and the billows at the pool. The [brush](../../src/ui/render/falls.ts)
draws the loose drops. Both read the map's outline of the near bank.

The first view shows the way down from the star pool. The second follows the cut through the return of the water.

```bash
pnpm exec tsx packages/world-map/testing/stage/stage.ts look map 0 1440x960x1 at=-956,-354,6.76
pnpm exec tsx packages/world-map/testing/stage/stage.ts film falls -0.5 7.3 1440x960x1
```
