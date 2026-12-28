# The glacier over the army

The fall of ice between 北冥雪原 and 中央神州 as it lies there until somebody presses it: one wide glacier where there was
a narrow one with bare cliff beside it, and deep in it a row of dark streaks. [The army](../README.md) stands behind it.
This paints it anew in about a minute, from the land as it was before to every level of
[the painting](../../map/README.md):

```bash
army/untouched/make.sh
```

With a folder behind it the pieces of the painting go there instead, to look at them first. Once they are in the
painting, cut its tiles anew:

```bash
uv run map/tiles.py --over -1242 1282 -339 1789
```

## How it is painted

| Step | What it does | Who paints then |
| --- | --- | --- |
| `folds.py` | wipes the cliff and draws the ice over it as plain forms: folds with bright crests and blue clefts, along the ways that it takes | `front` |
| `windows.py` | joins that window to the land and says what each later one shows: ice between the two icefalls and at the right end, and then the old icefall, which had only been painted from farther away, as finely as the rest | `between`, `closer` |
| `lobes.py`, with `windows.py` | The painter had set the old icefall beside itself. So the eastern half, a strip of snow above it and the lobe in the middle are put together out of single lobes of other icefalls, scaled and in another order, and he makes one piece of them. Then snow drifts up along the foot | `east`, `shoulder`, `foot`, `middle` |
| [`streaks.py`](../streaks.py) | lets the spears of two ranks of the host show deep in the ice | |
| [`map/levels.py`](../../map/levels.py) | puts what is new into every level of the painting | |
| `mist.py` | takes the clouds of the map off the ice and lets the powder snow at its foot drift, in the two windows that show it | |

`placed.toml` holds all that was drawn by hand, in map units: the ways of the ice, its folds, what was wiped, which lobe
was laid where, the drifting snow, the mist, and the windows. How a window is joined to the land and gets into every level
is told with [the ruin of the dragon](../../dragon/ruin/README.md#how-it-is-painted).

## Changing it

1. Change `placed.toml` and run `folds.py`, or `windows.py` with the name of a window, to see what its painter is shown.
   It lies in `.daoyuan/world-map/army/untouched` as `<painting>-before.webp`.
2. **A painting belongs to what its painter was shown**, and each window is painted over the ones before it. So have all
   from that one on painted again:

   ```bash
   uv run --env-file ../../../.env kit/paint.py army/untouched front 2
   ```

3. Look for twins in the take that you like best, for a painter copies what he is shown:

   ```bash
   uv run kit/twins.py originals/takes/army/untouched/front-1aa4e947-3.webp
   ```

   Copy it to `originals/army/untouched/front.webp`, run `make.sh` with a folder, and look for twins once more as soon as
   the tiles are cut:

   ```bash
   uv run kit/twins.py -1060 1385 -380 1720
   ```

4. When it is good, run `make.sh` without a folder and cut the tiles.
5. Where the ice ends elsewhere now, or snow drifts at another spot, draw `[mist]` in `placed.toml` anew. `mist.py` writes
   that into [the originals of the maps](../../map/maps/README.md#the-originals), and then the maps have to follow:

   ```bash
   map/maps/make.sh
   ```

6. **The ice falls exactly as it is painted here**, along clefts that `slabs.py` finds in it. If one of them lies
   elsewhere now, move its line in [`army/traced.toml`](../traced.toml). The land that the deer leaves behind shows the
   glacier from afar as well. So make both once more:

   ```bash
   deer/make.sh land
   ```

   ```bash
   army/make.sh
   ```

## The originals

`kit/fetch.sh army` fetches them with those of the army, and `kit/fetch.sh map` the painting. **None of them can be made
again as they are**.

| Original | What it is |
| --- | --- |
| `land-3`, `land-4`, `land-5` | the land before on these three levels, without the light of the map, each with a rim of land that did not change. The painting does not have it any more |
| `mist-ground-g3`, `mist-ground-g4` | the mist of two windows of the map as it hung there before the ice |
| `front`, `between`, `closer`, `east`, `shoulder`, `foot`, `middle` | the windows, in the order in which they were painted. [Their other takes](../README.md#the-takes) are kept as well |

[`paintings.toml`](paintings.toml) holds what the painters were told and shown.

## What was learnt

- **The finished icefall beside it was the best thing to show.** Pieces of it laid over the cliff looked like wallpaper,
  and folds drawn with every edge like a cut cake. A few soft forms that say where the ice goes were enough, once the
  painter saw how the real one is painted.
- **A painter who is shown an example copies it.** He set the whole old icefall beside itself, stroke for stroke, and all
  the many pictures of it had been looked at before anybody saw that. `kit/twins.py` finds it in five seconds.
- Without the example he made hair of the drawn folds, or towers with flat roofs. **What he needs is real ice to go by, and
  none that stands in the same picture**: a few lobes from elsewhere, stretched and roughly joined, told him all. A window
  that leaves the original out makes sure of it.
- One thing at a time. Asked for ice and for snow at its foot he took a blurred band for finished, and asked for more he
  painted surf. In a window of its own, with the old mist beside it, the snow came out at once.
- Where the land had been painted closely before, its levels show different pictures. What is new has to take the place of
  each of them (`kit/piece.py`), or the old ledge shines through from afar.
- What he keeps of a sketch is its faintest line: where the drawing ended in the mist there was an edge in the painting.
  The old mist lies over that now.
- The streaks have to lie under the snow on the ice, and none may be sharper than the ice around it. Their spacing gives
  them away, and nothing else has to.
