# The land over the deer

The north-east of 东极青木域 as it lies there until somebody wakes [the deer](../README.md): two ridges whose spurs hint
at its antlers, with giant trees at their ends, a little lake over its eye, and in the saddle between them the stump of
a gate from an older age. This paints it anew in about forty seconds, from the land as it was before to every level of
[the painting](../../map/README.md):

```bash
deer/untouched/make.sh
```

With a folder behind it the pieces of the painting go there instead, to look at them first. Once they are in the
painting, cut its tiles anew:

```bash
uv run map/tiles.py --over 3799 940 5440 2120
```

## How it is painted

No painter invented any of it but the stones. Peaks and trees were cut out of this very land and laid by hand along the
bows of two antlers, and then painters made them one with it.

| Step | What it does | Who paints then |
| --- | --- | --- |
| `ridges.py` | makes the lake larger, and lays 24 peaks and six giant trees along the ridges | `upper-west`, `upper-middle`, `upper-east`, `lower-west`, `lower-east` |
| `windows.py` | joins these five windows to the land and to each other, in the tone of the map | |
| `stones.py` | sets a gate and three stones into the saddle as flat grey shapes, and joins what became of them | `stones` |
| [`map/levels.py`](../../map/levels.py) | puts what is new into every level of the painting | |

`placed.toml` holds all that was placed by hand, in map units: the outlines of three peaks and of a tree, where each of
them was laid, how large it is and whether it is mirrored, the lake, and the stones. How a window is joined to the land
and gets into every level is told with [the ruin of the dragon](../../dragon/ruin/README.md#how-it-is-painted).

## Changing it

1. Change `placed.toml` and run `make.sh` with a folder. What the painters are shown then lies in
   `.daoyuan/world-map/deer/untouched` as `<painting>-before.webp`.
2. **A painting belongs to what its painter was shown.** So have every window painted again in which that has changed.
   `paintings.toml` counts the peaks of each window, and that has to go on being right:

   ```bash
   uv run --env-file ../../../.env kit/paint.py deer/untouched upper-west 2
   ```

3. Copy the take that you choose to `originals/deer/untouched/upper-west.webp`, and run `make.sh` with the folder once
   more.
4. When it is good, run `make.sh` without a folder and cut the tiles. The land takes the place of all that lies there,
   so what was mended in it since is lost.
5. **Much was traced on this land by hand, and no program makes it follow.** Wherever something stands elsewhere now, or
   is no longer there, trace it anew:

   | Where | What was traced |
   | --- | --- |
   | `SHORE`, `OUTLET`, `CROWNS` and `STONES` in `map/maps/over_deer.py` | the shore of the lake and where its water leaves it, the trees at the ends of the ridges, and the stones |
   | `originals/map/maps/solid.webp` | what stands in the mist |
   | `wide-e10` and `wide-e20` among the originals of [the maps of what moves](../../map/maps/README.md) | where streams run, mist hangs and leaves sway |
   | `foreground`, `meets`, `pillars`, `land` and `shore.untouched` in `deer/traced.toml` | what stands before the deer and its dust, where its coast breaks and its lake runs dry, and the shore of that |
   | `DEER` in the map's `art/deer.ts` | the outline of the ridges, at which a reader points |

   Then make the maps of what moves anew:

   ```bash
   map/maps/make.sh
   ```

6. **The deer carries this ground on its back** and breaks it as it rises. So cut out its own picture of it anew, and
   then make the deer once more. If the coast around the bay has changed, `empty` has to be painted again before that, for
   it shows this land as well:

   ```bash
   uv run kit/chart.py 3400 660 5800 3060 1.7066667 originals/deer/untouched.webp
   ```

   ```bash
   deer/make.sh
   ```

## The originals

`kit/fetch.sh deer` fetches them with those of the deer, and `kit/fetch.sh map` the painting. **None of them can be made
again as they are**.

| Original | What it is |
| --- | --- |
| `land-4`, `land-3` | the land before on these two levels, without the light of the map. Nothing had been painted closer there, and the painting does not have it any more |
| `upper-west`, `upper-middle`, `upper-east` | the ridges with their spurs, in three close windows |
| `lower-west`, `lower-east` | the land south of them, with the lake |
| `stones` | the gate and the stones |

[`paintings.toml`](paintings.toml) holds what the painters were told and shown.

## What was learnt

- What is cut out of the land itself has its hand, its colours and its light already, and a painter only has to join it.
  Mirrored and in other sizes three peaks are enough for two dozen. The farthest is the smallest, and each stands a
  little before the one behind it.
- Tell the painter how many peaks a window has, and that none of them may be left out, merged or smoothed away.
- A painter makes a whole window a little lighter or darker. So a window gets its broad tone from what was shown, and
  only what is fine comes from the painter.
