# The alchemy house in 杏临谷

The small house east of the chained tower already stands in the painting. The terrace sits at the edge of a fine tile,
where the roof becomes hard to read up close. A feathered inset follows that same roof, path, pine and cliff. The tiles
stay intact.

From the repository root, with [the originals](../README.md#originals) present, run the following to rebuild the three
sheets or see them with the map's camera.

```bash
packages/world-map/tooling/alchemy/make.sh
pnpm exec tsx packages/world-map/testing/stage/stage.ts look alchemy 1.5 2.35 5.45 7.13
```

| Sheet | How it is made |
| --- | --- |
| `alchemy-house.avif` | A small copy of `house` for a quiet map. The outer crags and mist give way to the original painting. |
| `alchemy-close.avif` | The same ground at the scale of the shot. |
| `alchemy.avif` | `rafters` beside the loose tiled roof, then sixteen drawings from `disciple` aligned by their feet. |

The three sheets also appear as PNGs in `.daoyuan/world-map/alchemy` before encoding.
Check the join of the roof over the rafters there, especially the fine edges near the chimney.

[The traces](traced.toml) follow the finials and the lip of the chimney and place the feet under each pose. The second
painting gave the valley a different blue. Carrying the colour difference in from just outside the roof keeps its old
silhouette out of the mist when the roof moves. The rafters only darken under the eaves.

[The prompts](paintings.toml) record the three originals. [Both guides](../originals/alchemy/before) show the map
before the inset was added. The guide called `terrace` was centred at (138, −1032) with 28 pixels per 亿里 at 1536 × 1024.
The wider view called `valley` supplied the brushwork and light at (8, −1085) with 4.5 pixels per 亿里 at 1520 × 1080.
The full 1536 × 1024 painting in `originals/alchemy/rafters.webp` shows the exposed beams and the mist behind them.
Each run cuts out the rectangle in `ALCHEMY.sheet` from both paintings and saves the exposed patch for inspection
in `.daoyuan/world-map/alchemy/rafters.webp`. If the eaves move, change that rectangle and trace the new roof.

The [art](../../src/ui/art/alchemy.ts) gives the layout to the packer and the shaders. The [course](../../src/ui/life/alchemy.ts)
keeps the jump and the settling of the tiles on one clock. Smoke, light and flying cinders are drawn by the
[shaders](../../src/ui/render/shaders/alchemy.ts) from the same clock and the grain of the map.
