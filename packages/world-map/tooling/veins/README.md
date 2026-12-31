# The light of the nine dragon veins

The light that a reader wakes under the hills around 神都洛阳, and the rock that shows it. What the map does with them
stands in the [README of the package](../../README.md#the-nine-dragon-veins). This makes their three sheets anew, in a
quarter of a minute:

```bash
veins/make.sh
```

| Step | From | To |
| --- | --- | --- |
| `stone.py` | the paintings `north` and `south`, the contours of the outcrops, and the map | `veins-stone.avif`: nine outcrops of rock, in each of which a dragon can be found |
| `light.py` | the map with this rock laid into it, and the ways of the nine currents | `veins.avif`: in red the seams, in green the light that they shed, and in blue when the light gets there. `veins-hint.avif`: the two passes that glimmer at rest |

Both work on the stage that `stage.py` describes: the ground of `VEINS.body` with three pixels to a map unit. Everything
that was drawn by hand lies on it, in [`traced.toml`](traced.toml): the ways along the crests, where each of them runs
too deep to be seen, and the contours of the outcrops. It is counted from the north-west corner of that ground, so
whoever moves the corner moves all of it. The tiles of the map stay as they are, for the rock lies over them only while
the light is there.

`VEIN_WALLS` in `art/veins.ts` says how far on its way the light is when it gets to the walls, and `VEIN_PASSES` where the
passes lie. So after a change there the sheets have to be made anew.

## The originals

`kit/fetch.sh veins` fetches them, and **neither can be made again**.

| Original | What it is |
| --- | --- |
| `north` | all the hills around the city, with gold in their rock. The outcrops in the north, the west and the east are cut from it |
| `south` | the four ridges south of the city once more, seen from behind |

GPT Image painted both over pieces of the map. [`paintings.toml`](paintings.toml) holds the prompts, and `guides` the
lines that were drawn by hand to show it where. The pieces are no originals, for the map still has them. Whoever wants
another take cuts them out first:

```bash
uv run kit/chart.py -277.3333 -435.3333 277.3333 -62 3 ../../../.daoyuan/world-map/veins/north-before.webp
```

```bash
uv run kit/chart.py -217.3333 -513.3333 276 -226 3 ../../../.daoyuan/world-map/veins/south-before.webp
```

`place` in `traced.toml` says where a painting lies on the stage.

## What was learnt

- **The mountain is the dragon.** At first a painter drew dragons in gold ink on black, with antlers, whiskers and
  glowing eyes, and their heads were laid on the crests. They were too complete, and nine of them hung over the map as
  if they did not belong to it. Now a head is a brow of rock, a few slabs for a snout and two crags for horns. One sees
  a mountain first, and the dragon at the second look.
- **The light is found and not drawn.** `light.py` takes the slabs, edges and cracks that are painted there already, so
  the gold always fits the rock.
- A light that goes on without a break floats above the ground. It has to sink where its way crosses a saddle (`sinks`)
  and to end at trees, mist and water.
- GPT Image paints the whole piece anew. It moved what it should have kept, the south by two pixels of the stage, and
  added what nobody had asked for: heads on other ridges, and two in the south that looked away from the city. So the
  south was painted once more, with lines that show how horns lie that are seen from behind, and of both paintings only
  the outcrops are used.
- One of them came to lie over the fall of a brook. It is the third entry under `paintings` and lies 16 亿里 lower than
  it was painted.
- The tones of a painting drift away from those of the map, but only slowly from place to place. So a wide blur finds
  the drift. Gold is brought back less than stone, or it would turn into stone again.
- What glimmers at rest is a sheet of its own, for every reader loads it. It has a seventh of the bytes of the whole.
- The three numbers of the light map have nothing to do with each other, and in blue the smallest unevenness shows: under
  the walls a step of 255 is nearly a tenth of a second. So they are packed apart (`keep_numbers`) and not as colours.
