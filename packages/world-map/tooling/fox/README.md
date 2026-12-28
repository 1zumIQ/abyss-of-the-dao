# The fox cub in 青丘国

The pine, the round terrace and the peach trees stand in the original tiles. The [two views](../originals/fox/before)
give the camera and the light for a closer look. `spring` is 1536 × 1024 at `at=3046,959,32`. The wider `lake` is
1540 × 1050 at `at=3041,961,11.6`. The paving fades back into those tiles as the camera leaves. If a drag keeps
the camera close, the paving stays and the four resting drawings suffice again.

From the repository root, with [the originals](../README.md#originals) present, run

```bash
packages/world-map/tooling/fox/make.sh
pnpm exec tsx packages/world-map/testing/stage/stage.ts look fox 1.35 2.72 4.3 5.24 8.1 9.02 10.26 11.32
```

The stage follows the [clock](../../src/ui/life/fox.ts) straight through both holds. In the map each needs a tap.
An absolute path after `make.sh` sends the three AVIFs to that folder. Repacking needs only the workspace tools and
`avifenc`. [The prompts](paintings.toml) are for painting another take.

| Sheet | What it shows |
| --- | --- |
| `fox-cub.avif` | Four small drawings for the wait under the tree and the glance up at the reader. |
| `fox-terrace.avif` | The close painting. Its edge falls short of the moving water. |
| `fox.avif` | The complete drawings in rows of eight, then the mask of the near sprays. |

When replacing a pose sheet, [measure the figures](measure.py) before choosing the cuts. From the repository root:

```bash
uv run --directory packages/world-map/tooling fox/measure.py cub shoes spirit flight turns bows
```

A path to a new transparent sheet works in place of a name. The printed boxes exclude the far right and bottom
coordinates. Check the gold rectangles on `.daoyuan/world-map/fox/<name>-cuts.webp` for loose hairs and detached
pieces. Leave room for those in the cuts and mark the supporting foot by hand.

The [cuts](traced.ts) give the ankle or the balance point in each drawing. Numbers in `WISHES` count from zero.
`cub` takes 0–11, `shoes` 12–19, `spirit` 20–31 and `flight` 32–43. The intervening gestures in `turns` and
`bows` take 44–55 and 56–67. In three drawings a tail held in the hands still appeared behind the shoulder.
The paths in `folded` follow the fur of the remaining tail and the sleeve.

[The packer](sheet.ts) takes the outline of the flowers from the pink above the dense foliage in `terrace`.
The [shader](../../src/ui/render/shaders/fox.ts) reads that mask in the coordinates of the paving, so the cub and its
shadow disappear behind the same petals. The shower uses the map's own petal shader and the colours of 青丘.
