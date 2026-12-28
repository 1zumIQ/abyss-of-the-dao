# The deer

What sleeps under 东极青木域, roughly a deer: its three films, the land that it leaves behind, and all that the map has to
know of both. What the map does with them stands in the [README of the package](../../README.md#the-beast-under-东极青木域),
and how the land over it was painted that nobody has disturbed yet in [`untouched`](untouched/README.md). This makes all of
it anew, in about ten minutes on an M-series Mac:

```bash
deer/make.sh
```

**It is one body.** The mountain that sleeps there, the beast that stands and all that lies between them are the same
painted stone on the same joints. Nothing of it is ever exchanged for another picture, and the land on which it sleeps is
the last picture of the film that goes before it, only finer. So whatever you change, change it in the body, and all else
follows.

| Stage of `make.sh` | Step | What it makes |
| --- | --- | --- |
| `body` | `foreground.py`, `lands.py` | what stands before it and before its dust, and the land with a broken coast and a dry lake |
| | `pieces.py`, `relief.py` | the painting of the standing deer, taken apart along its crests, and how far each spot stands out |
| | `carried.py` | the paint of the lying neck and leg, brought back onto the pieces that move there |
| `ground` | `clods.py`, `loosen.py` | the forest over its back in clods and the coast in slabs, when each comes loose, and what pushes it |
| | `kit/physics.py`, `weigh.py` | their way, by Blender, and then with the weight of land |
| `rise`, `lie`, `wake` | `frames.py`, `pops.py` | every frame of the film but for its dust, and what appears or vanishes in it from one to the next |
| | `dust.py` | where dust rises, and how each of its billows goes |
| | `kit/clouds/bake.ts` | that dust, drawn on the graphics card before and behind the deer, and how much of the deer it hides |
| | `films.py` | the film in the four forms in which the map plays it |
| `land` | `resting.py`, `land.py` | the deer as it lies there, on its land, as fine as the closest tiles |
| | [`map/changed.py`](../map/changed.py), [`map/together.py`](../map/together.py) | the tiles of that land, and those on which another wonder has changed something as well |
| | `maps.py`, `pictures.py` | how that land moves, and the pictures between and under the films |
| | `measures.py` | whether the map's code still has the right outline and the right eyes |
| `times` | `times.py` | when every spot of the ground changes in the films, once all three are there |

Without a word `make.sh` runs all stages, and with some of their names only those, in that order. A single step runs by
itself as well: `uv run deer/pieces.py`. Each says at its head what it does, and if something is missing, which stage
makes it.

`make.sh` takes no folder and always writes into the map's art. To look at something there first, run the step that makes
it with a folder: `films.py`, `maps.py`, `pictures.py`, `times.py` and `map/changed.py` take one.

`space.py` says where everything lies: on the map, on the canvas on which it was traced, in a film and in space.
`traced.toml` holds what was traced by hand. The deer itself is in `body.py` (its form), `motion.py` (how it moves),
`water.py` (its lake, what slops out of that, the surf) and `figure.py` (all of it in one moment). `scenes.py` and
`breakout.py` put it into its films. They all build on `raster.py`, which draws painted surfaces, `cutouts.py` for its
head and trees, `surroundings.py` for the ground that hides and lifts it, `tracing.py` and `originals.py`.

## Changing how it moves

1. The keys of all joints stand in `motion.py`, by name. Look at a stretch of a film, over its land and without dust,
   or with `dust` at the end once that is made:

   ```bash
   uv run deer/look.py lie 3.0 3.8 16
   ```

   That needs what the stage `body` makes, and for `rise` what `ground` makes as well.
2. Then make the film, and all that follows from the change:

   ```bash
   deer/make.sh lie times
   ```

   | What you change | What to make |
   | --- | --- |
   | `LIE` or `WAKE` | that film and `times` |
   | `RISE` | `ground rise times`, for the deer pushes the clods. **Without `ground` the old ones fly beside it**, and nothing says so |
   | how it lies in the end: `LYING_…` and the last keys of `LIE` | `body lie wake land times`, but all of it for hip, knee and shin, for the leg unfolds from there as it rises |
   | `clods.py`, `loosen.py`, `kit/physics.py`, `weigh.py` | `ground rise times` |
   | `breakout.py` | `rise times` |
   | `dust.py`, or what is in `kit/clouds` | the film and `times` |
   | `water.py` | `rise lie wake land times` |
   | `SWELLS` in the map's `art/deer.ts` | the films over this ground and `times`, and for the rise `ground` before them |
   | `neck` or `leg` among the originals | `body lie wake land times` |
   | another of the closer paintings, or tiles of the map elsewhere in the mortal world | `land` |
   | anything else, such as `body.py`, `traced.toml`, another painting, or the tiles around it | all of it |

3. `pops.py` runs with every film and says what appears or vanishes from one frame to the next.
4. If it comes to rest elsewhere, what `measures.py` then calls new belongs into the map's code.
5. **Wherever it moves otherwise, its dust has to follow.** `dust.py` takes the joints and the clods as they are, but when
   it strikes the ground is written there. A second is enough for a picture with other dust, for each is drawn by itself.
6. For the last word look at it in the map, frame by frame wherever a film and a picture take over from each other.

A film is made over a ground that moves exactly as `SWELLS` says. **Not even rounding is harmless**: the ground pushes the
clods of the first film, and after five hundred-thousandths of a difference some of them flew somewhere else.

**If `wide-e10` or `wide-e20` in `art/motion` is made anew for another reason** by [its programs](../map/maps/README.md),
fit both to the land over the deer, and then make its own land, for `maps.py` begins with them:

```bash
uv run map/maps/over_deer.py
```

```bash
deer/make.sh land
```

## The originals

`kit/fetch.sh deer` fetches them, and **none of them can be made again as they are**.

| Original | What it is |
| --- | --- |
| `untouched` | the land before the deer ever rose, on its canvas of 4096 pixels: a piece of the map (`kit/chart.py 3400 660 5800 3060 1.7066667`). It is kept so that the rocks of the first film go on falling as they do when the tiles of the map are only packed anew |
| `standing` | the deer in its land, 200 pixels of the canvas higher |
| `empty` | the bay without it |
| `back`, `loins`, `left`, `right`, `bay`, `east`, `foot`, `head` | the sleeping deer once more, closer than the films show it |
| `neck`, `leg` | the same for what shows only while it lies |
| `rock`, `tree`, `range`, `great-tree` | pieces of the published map that a painter was shown |
| `standing-body-before`, `standing-crown-before`, `standing-bay-before`, `empty-before` | the collages that the painters of `standing` and `empty` were shown. No program here makes them |
| `dry-before` | the same for the bed of its lake, which has run dry. That take is not kept by itself: it was laid into `standing`, and from there it came into `empty-before` and `empty` |

[`paintings.toml`](paintings.toml) holds the prompts. What the painters of the closer windows are shown is no original, for
`windows.py` cuts it out of the deer as it lies there now, and writes it to `.daoyuan/world-map/deer`. To have a window
painted once more, begin with that:

```bash
uv run deer/windows.py head
```

```bash
uv run --env-file ../../../.env kit/paint.py deer head 2
```

Neck and leg are shown in the paint in which the deer stands. So run `resting.py bare` before that, and after it
`carried.py` and `resting.py` once more. The two pieces of the map beside each window are these:

```bash
uv run kit/chart.py 4180 1330 4560 1620 5 originals/deer/rock.webp
```

```bash
uv run kit/chart.py 4880 1180 5200 1420 5 originals/deer/tree.webp
```

`standing` was put together out of four takes and the map around them: its body, its crown, the bay and the dry lake. The
design came from GPT Image, but nothing of that is in it: the old ground was smoothed, the lines of the rock were drawn
by hand, and Nano Banana painted over that.

## What was learnt

- **Before anything is animated, both ends have to be the same thing.** Once the sleeping mountain was a painting of
  another body than the standing one. So rocks had to rise out of the ground to build it, and no smoke mends that.
- Stone only ever falls. A collapse that is played backwards looks senseless, loose stones around it look like black dots
  that hover, and something so large that trembles looks nervous.
- A neck as one net stretches like rubber, and one that is bent along a curve gets folds like cloth. Rigid plates that
  slide over each other look like rock.
- What shows only at rest has to be painted at rest and then move from there. Colours may blend on the way, but an outline
  has to wander, or teeth of rock pop out of nothing.
- The film holds a piece of the land only from the moment in which that moves. The map lives and a film does not, so a
  clod that lay on its own place for a while changed the tone of a whole cape.
- What falls in a game engine is as light as a pebble. Without `weigh.py` a slab flew 117 pixels in a sixtieth of a
  second.
- **Dust that nobody sees hides nothing.** Once it was as thin and as grey as the mist, for fear that it might be too much,
  and every seam lay bare. It has to be thick where something is to be hidden, and nowhere else.
- It has to come out of the very line on which one sees two things meet. That was not where the body stands but the edge
  behind which it slides down, up to 80 pixels higher.
- Dust belongs to the land once the land cuts it off. Before the range, the hills and the pillars were outlined it looked
  laid on, whatever its colour was.
- It has a few great forms with light from one side, and shadows that are not dark. Many small ones look like popcorn, one
  beside the other like a caterpillar, and small puffs before bright rock like chips and stains. There only veils do.
- All that breaks loose counts as one plane for it. When every clod had a depth of its own it cut the dust like paper.
  But whatever else differs in depth the brush has to keep apart, or a gap without dust opens around all that stands
  before it.
- Whatever has no place of its own in the depth draws its outline into the dust: a box that stood for the head, the
  shadow on the sea, a leg that shows piece by piece behind the slabs before it. Over the coast all dust therefore lies
  before the leg, which then comes out of it.
- Where most breaks up, at the coast, it takes a storm. The first one was a single dark mass. It has to stay low, with
  the slabs seen over it, and what fills a hole has to spill over its edge, or it looks like a box.
- It is no simulation. One of moving air gave mush, and nothing in it could be put where a seam was.
- Drops of water that one can count look like cotton, and fingers of water like glass.
- Whatever stands in water has to hide the far side of the splash, or stone looks like glass.
- What nobody saw before the dark sea shows as soon as something bright comes behind it. The outline of the leg took in
  three pixels of water, which became a dark line.
- **Compare every frame with the one before.** Sheets of chosen moments looked right for hours while an ear was gone for
  half a second. And compare the packed film with what was packed: x265 got single blocks wrong, which flashed up in the
  branches for a thirtieth of a second and only in Safari. `pops.py` and `films.py` do both by themselves.
