# The army in the glacier

What stands in the ice between 北冥雪原 and 中央神州: a host of demonic cultivators that froze in a single moment as it
climbed to the snowfield, the wall in which it stands, and the film in which the outer ice comes down from that. What the
map does with it stands in the [README of the package](../../README.md#the-host-in-the-glacier), and how the glacier was
painted that hides it at first in [`untouched`](untouched/README.md). This makes all of it anew, in about five minutes on
an M-series Mac:

```bash
army/make.sh
```

**The host never moves, and it is the same host everywhere.** `ranks.py` lays out where each of 2,668 men stands, how
large he is and where his spear points. The streaks that a reader finds in the untouched ice are the spears of two of
these ranks, what the pointer reveals is a piece of the bared wall, and what stands there in the end is that wall. So
whatever you change, change it in the ranks, and have the wall painted again.

| Stage of `make.sh` | Step | What it makes |
| --- | --- | --- |
| `land` | `wall.py wall` | what the painter of the wall was shown: the host, broken ice around it and ruins at its foot, as plain forms |
| | `land.py` | the painted wall on the map, as fine as the closest tiles |
| | [`map/changed.py`](../map/changed.py), [`map/together.py`](../map/together.py) | the tiles of that land, and those on which another wonder has changed something as well |
| | `maps.py`, `pictures.py` | how that land moves, what lies under the film, and what one sees through the ice |
| | `spears.py` | the 1,184 blades that one sees in the wall, on which light plays once that lies bare |
| `fall` | `slabs.py` | the outer ice in 28 slabs and these in 59 blocks, and 190 splinters |
| | `fall.py`, `kit/physics.py` | how they come down |
| | `frames.py`, `pops.py` | every frame of the film but for its snow, and what appears or vanishes in it from one to the next |
| | `snow.py`, `kit/clouds/bake.ts` | where snow is thrown up and how each of its billows goes, and that snow, drawn on the graphics card |
| | `films.py`, `times.py` | the film in the four forms in which the map plays it, and when each spot of the land changes under it |

With the name of a stage `make.sh` runs only that. A single step runs by itself as well, and each says at its head what it
does. It always goes into the map's art. To look at something there first, run the step that makes it with a folder:
`films.py`, `times.py`, `pictures.py`, `maps.py`, `spears.py` and `map/changed.py` take one.

`traced.toml` holds what was laid down by hand: the broken faces beside the wall, the ranks, the banners, the clefts along
which the ice breaks, the lumps that go first and the ruins. `space.py` says where everything lies, on the map and in
space. **When what happens, what the film shows and the line around the gap (`GAP`) stand in the map's own code**
(`art/army.ts`, `life/army.ts`), and come from there (`kit/facts.py`). `figures.py` cuts out the men and the banners, and `blocks.py`
draws the ice at any moment.

## Changing how it falls

1. Look at the bare ice at some moments, or at a stretch of it as a film:

   ```bash
   uv run army/look.py 4.6 6.2 16 2.4
   ```

   And at the finished film over its land, once `frames.py` and `snow.py` have run. It bakes only these moments:

   ```bash
   uv run army/look.py snow 1.4 3.6 5.2 6.4 7.3 9.4
   ```

2. Then make what follows from the change:

   | What you change | What to make |
   | --- | --- |
   | the ranks, the banners or the wall in `traced.toml`, or `GAP` in the map's `art/army.ts` | [`untouched`](untouched/README.md), for the streaks, then the wall itself, and all of it |
   | `[slabs]` in `traced.toml`, `slabs.py`, `fall.py`, `blocks.py` | `fall` |
   | `snow.py` | the steps from `snow.py` on |
   | `FALL` or `FALL_FROM` in the map's `life/army.ts` | `fall` |
   | tiles of the map around it, or `ground-g3` and `ground-g4` in `art/motion` | `land` |

3. `pops.py` runs with every film. **What moves is at the top of its list. Anything else there is a fault.**
4. At 7.3 seconds the map puts the new land in the place of the old one, so snow has to hide all that differs by then.
   `times.py` says how much of it is not quite hidden: a few thousandths, where the two hardly differ.

## The originals

`kit/fetch.sh army` fetches them, 120 MB, and **none of them can be made again as they are**.

| Original | What it is |
| --- | --- |
| `wall` | the wall that lies bare, with the host, the broken ice and the ruins, 4992 pixels wide |
| `soldiers`, `banners` | eight men seen from behind and three banners on nothing, with which the wall was laid out |
| `break` | freshly broken ice, for the sides of the blocks |
| `untouched` | the wide glacier and the land before it ([README](untouched/README.md#the-originals)) |
| `designs` | three designs by GPT Image. Nothing of them is on the map |

[`paintings.toml`](paintings.toml) holds what the painters were told and shown. To have the wall painted again:

```bash
uv run army/wall.py wall
```

```bash
uv run --env-file ../../../.env kit/paint.py army wall 2
```

Then copy the take that you choose to `originals/army/wall.webp`. The painter of `break` was shown the fresh face to the
right of the wall, which was cut out of `wall`: 580 by 1600 pixels from 4180 and 900 on, half as large again. The designs
began with this piece of the map:

```bash
uv run kit/chart.py -1240 1284 -340 1788 2.6666667 ../../../.daoyuan/world-map/army/site.webp
```

What answers a touch once the ice has fallen needs none of these programs but `spears.py`: it is drawn as it is seen
(`render/shaders/army.ts`). `hand=EAST,NORTH` says where the wall is touched:

```bash
pnpm exec tsx ../testing/stage/stage.ts look army changed at=-766,1545,2.2 hand=-850,1520 0.1 0.6 1.2 2.1
```

## What was learnt

- **A painter cannot count.** Asked for a host he paints a crowd. Laid out man by man as an under-drawing it became ranks,
  battalions and lanes, and he gave each of them armour.
- He kept every man and every blade where they had been laid out, to the pixel. So light can be laid on each of 1,184
  blades by itself, close up and from afar, and no picture had to be made for that.
- **The light belongs behind the men.** Laid over the wall as a brighter ring it was the ping of a radar. Only where it
  lifts the ice and leaves the men dark, and is let through sooner where that is clear, does one see how many they are.
- The wall is painted from afar as well. As dark as close up it was a black hole in the snow, so it keeps only a part of
  its contrast on the coarse levels (`changed-kept`).
- Farther banners sink into the ice as they should, until nobody finds them. `lifted` gives them back a little red.
- **Ice breaks along its clefts.** Cut into even pieces it was a heap of dice, and cut across its folds it was paper. Along
  the dark clefts of the painting every slab is a pillar that is shaded at its edges already, and nobody sees the cuts
  while it stands. Across a pillar it breaks in teeth: along an even line the fresh ice was a ribbon.
- The slabs go as somebody has laid down, and only what rolls is left to its weight. When all of them were bodies they
  burst apart where they touched, flew up over the edge and got stuck on the wall.
- What breaks off slants backwards, so that one sees the fresh top of the lower slab once the upper one is gone. At the
  edge of the snowfield it goes straight down instead, or boxes of glass stand in the snow.
- **Broken ice has the colours of the glacier** and few of them, from its deepest cleft to its snow (`COLOURS`). The
  painted sheet only gives the strokes. In its own colours it was plastic.
- Ice that still stands hides what is behind it, **by its painted face and not by the slope behind that**. Where one slab
  had begun and the next one had not, fresh faces flashed up for a tenth of a second. No chosen moment had shown that, and
  `pops.py` found it at once.
- The painting has its shadows already. Only what is new of them may be laid over it, or a slab gets darker in the moment
  in which the film takes it over.
- A pixel at the rim of a block shows what is far behind it as well. It goes by the farther of the two, or snow between
  them leaves a dark line around the block.
- **A cloud is a few towers and not many puffs**: a round head with lobes, and a stem. It is lit from above and from
  before, and by its great forms. The same number of billows spread evenly was a wall of popcorn.
- Snow has to be white in the light and blue in the shade, with steps between them. With the grey of dust it was smoke.
