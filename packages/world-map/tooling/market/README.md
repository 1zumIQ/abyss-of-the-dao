# The market in 东极青木域

The tree stands at E 2974, N 324. The bend in the stream, the lower bough and the white falls locate it on the
old painting. The stalls are dark in the tiles. Each lamp carries the light it casts on cloth, wood, fruit and
stone, so that when it goes out, all of that goes with it.

## Originals

[Six paintings](../README.md#originals) (`originals/market`) and [three earlier views](../README.md#originals) (`originals/market/before`) go with the
[prompts](paintings.toml). The views record the old ground before the finer tiles covered it. The hollow was seen
at `at=2985,332,8`, the whole tree at `at=2940,436,3.84` and the forest that gave it its colours at
`at=2985,1070,5`. All commands below run from [the tooling folder](../README.md#running-them).

| Painting | Where to change it |
| --- | --- |
| `hollow` | [The lamps](lamps.ts) cool the ground for the tiles and paint the four pools of light separately. The [lamp positions and paths](../../src/ui/art/market.ts) are traced on this painting. |
| `canopy` | [The tree](tree/paint.ts) joins the dark hollow to the larger painting and takes out the light that the map puts back when cutting tiles. |
| `walk`, `turn` | The fox, rabbit and raccoon dog in profile and seen from behind. [The traces](traced.ts) place their feet on the same line in all four phases of a step. |
| `mouse`, `listen` | The mouse comes down the steps and offers an acorn. The three traders round the bend and listen. The two rows of the last painting were drawn at different scales. |

## Lamps and traders

For a change of pose or colour, only the following steps are needed. The packer uses the workspace's sharp,
ImageMagick and avifenc. An optional output folder after `market/make.sh` receives both AVIFs.

```bash
kit/fetch.sh market
market/make.sh
```

[The packer](sheet.ts) aligns the 38 figures, shades their loads and adds shadows at their feet. In
`.daoyuan/world-map/market`, `light.png` shows the four lamps and `market.webp` the assembled sheet, four cells across
and eleven rows high. The first row becomes `market-lamps.avif` and the other ten `market-porters.avif`.
The changing light on a load belongs to the [shader](../../src/ui/render/shaders/market.ts).

## Tree and motion

For a new hollow, remake both the lamps and the tree. With the market originals above, run these in order.

```bash
kit/fetch.sh map
market/tree/make.sh
uv run map/tiles.py --levels 5 6 7 --over 2908 300 3030 468
map/maps/make.sh
```

The tree step leaves `unlit.png` beside the light. It writes seven files under `originals/map`. To inspect them
without changing the map, give `market/tree/make.sh` a folder and stop there.

- In [the painting](../map/README.md), `5-21-14` covers the crown, `6-42-29` and `6-43-29` the roots and the path, and
  `7-86-59` the hollow. The coarser levels stay as they were.
- In [the motion window](../map/maps/README.md), [wind.ts](tree/wind.ts) reads the flow, mist and sway from
  `wide-e01` and `wide-e11`. The [three outlines](tree/traced.ts) keep water and drifting mist below the ledge and
  let the leaves move. Without the local window the current carries pieces of the road away.

The stage points at the hollow at zero and moves away a second later. For the whole tree use `at=2984,381,2.5`.

```bash
pnpm exec tsx ../testing/stage/stage.ts look market -1 0.3 2.4 8.5 13.2 1600x960x1 at=2994,322,13.8
```
