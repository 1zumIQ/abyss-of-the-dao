# The bargain at the foot of 万宝楼

Run these from the repository root with the [map tools](../README.md#running-them).

```bash
packages/world-map/tooling/bargain/make.sh
pnpm exec tsx packages/world-map/testing/stage/stage.ts look map 0 1.5 3.5 960x520x1 at=-33,-56,17.4
pnpm exec tsx packages/world-map/testing/stage/stage.ts film bargain 0 8.9 1280x720x1
```

The originals are the brush strokes in [traders.ts](traders.ts) and [ink.ts](ink.ts).
The first draws the people, the second the hands at work, the merchandise, the sword and the
abacus. The two PNG sheets land in `.daoyuan/world-map/bargain`. Give `make.sh` an absolute
output folder to compare the AVIFs there with the ones in `src/ui/art/wonders`.

- `bargain-stall.avif` holds the offers and refusals, a glint on the bottle and a few strokes
  on the bins. The stone post is cut out at the buyer's heel. The awning is still the map's moving cloth.
- `bargain.avif` holds the looks, the theft, the vault and the two flights. The last two rows
  carry the silhouette of the roofs in alpha. The [scene clock](../../src/ui/life/bargain.ts)
  turns the riders while they are hidden. Both drawings and their trails pass under the same edge.

If the shops move, trace them again on the original [street view](../../src/ui/art/bargain.ts).
The feet and the top of the counter are measured on that view. The drawings use twice its scale.

```bash
pnpm exec tsx packages/world-map/testing/stage/stage.ts look map 0 1792x680x1 at=-23,-48,20
```
