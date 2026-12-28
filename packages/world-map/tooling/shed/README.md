# The snakeskin at 碧玉温泉

From the repository root, run `packages/world-map/tooling/shed/make.sh` with the workspace's Chromium and `avifenc`.
An optional output folder is relative to `packages/world-map/tooling`. The original paths, washes and seeded strokes are in
[`paint.ts`](paint.ts). They need no other originals. The sheets are laid out in [`art/shed.ts`](../../src/ui/art/shed.ts).

- `shed-bank.avif` holds the little skin, the blades on either side of the snake and a few strokes on the moss and paving.
  The grass covers the neck as the snake goes into the crack. The upper jaw covers the end of the skin as the lower jaw closes under it.
- `shed.avif` holds the neck, head, lower jaw, tongue and the same skin at full length. Both hems of the large skin were traced by hand.
  Offsetting a single centreline by the width of the skin pinched the scales into a point on the tight turn behind the island.

To see the two studies in the coordinates of the tracings, then the bite, retreat, calm, rise and wave, run these from the repository root.

```bash
pnpm exec tsx packages/world-map/testing/stage/stage.ts look map 2 1440x900x1 at=2986,1335,30
pnpm exec tsx packages/world-map/testing/stage/stage.ts look map 6 1440x900x1 at=3004,1361,13
pnpm exec tsx packages/world-map/testing/stage/stage.ts look shed 1.67 2.68 3.11 4.21 6.9 8.6 9.78 10.29 1440x900x1
```
