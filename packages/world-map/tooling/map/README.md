# The painting

The map is one painting of the mortal world and of the immortal realm above it. It lies in
[`originals/map/painting`](../originals/map/painting) as it was finished: without loss, and without the light in which
the map shows it. These programs cut it into tiles, read and write any piece of it, and mend what is wrong with it. How
it was painted at first stands in the [README of the package](../../README.md#how-it-was-painted), and what moves in it
in [`maps`](maps/README.md). This cuts all of it anew, in about seven minutes on an M-series Mac:

```bash
map/make.sh
```

| Program | What it does |
| --- | --- |
| `tiles.py` | cuts the painting into the tiles of all levels, or only into those of some levels or over a piece of ground |
| `pictures.py` | makes `thumbnail.webp`, a piece of the painting for the folded button, and `wanderer.webp`, 天机阁 on its bank of mist |
| `mend.py`, `laying.py` | have a spot painted anew, and lay that into every level so that nobody sees where |
| `levels.py` | puts what a wonder changes into every level: the ruin of the dragon, and the lands over the deer and the army |
| `changed.py`, `together.py` | cut the land that a wonder leaves behind into tiles of its own, and those that several have changed |
| `noise.py` | the noise in the mist under the wanderer, with which [`maps`](maps/README.md) finds the borders of the lands as well |

[`kit/painting.py`](../kit/painting.py) reads any piece of the painting at any size, and writes pieces of a level back into
its sheets.

## How it lies there

The painting has the levels 3 to 7 of the map. Level 3 is whole. A finer one has paint only where something was painted
as closely as that, and lies over those before it. Its paint fades in from where it ends (`FADES`), and in the open sea
the levels 4 and 5 leave level 3 as it is, for that is one sea for all coasts.

**Each tile of these levels has a sheet of its own name.** `7-57-61.webp` is the square that the tile `7-57-61.avif`
shows, without its rim. Where the sheet is transparent its level has no paint. Six sheets hold so little that they have
no tile.

| Level | Sheets | MB | Painted, in million pixels |
| --- | --- | --- | --- |
| 3 | 96 | 72 | 101 |
| 4 | 232 | 210 | 193 |
| 5 | 238 | 173 | 161 |
| 6 | 323 | 162 | 156 |
| 7 | 495 | 240 | 236 |

**None of the five can be left out.** A coarser level is the finer one made smaller, but each was joined and rounded by
itself. Where both have paint 58 to 92 percent of the pixels differ by no more than one step of 255. The others lie
mostly along the seams of the windows in which it was painted, and on the levels 4 and 3 a twelfth of all differ by more
than 8.

The [ruin of the dragon](../dragon/ruin/README.md), [land over the deer](../deer/untouched/README.md),
[glacier over the army](../army/untouched/README.md) and [market tree](../market/README.md) have their own programs. The
tree owns four whole sheets on levels 5 to 7. Change its paintings and traces before cutting the tiles. A change to those
sheets alone would be lost on the next run.

## How a tile is made

- **Levels 4 to 7:** the levels up to its own are laid over each other, as fine as the last of them, and get the light
  of the map (`graded`). A tile is there where its level shows paint of its own.
- **Levels 0 to 3:** level 3 is made smaller and drawn as one sees things from afar: small contrasts go, great forms
  stay, and there is a little more air (`from_afar`). The places (`SITES` in the map's `art/sites.ts`) and the bones of
  the dragon keep their contrast and their colour, to be found by.

`QUALITY` says how well each level is kept. From the same sheets the same tiles come out, byte for byte.

## Mending a spot

[`traces`](traces) keeps the outlines and the words of the first repairs, 317 spots. Find one by its coordinates or
its words, and move what is of use into [`mends.toml`](mends.toml). There `px` is the side of the window in pixels of
level 7, so divide it by the pixels per map unit of that level to get `side`. Check the fit on today's map first.

The painting is liked as it is. **Mend faults, design nothing anew, and have nothing painted anew that is fine.** There
are two kinds of faults:

- **Something is wrong:** it leans, bends, is twisted or lopsided. Then all of it is cut out, with its glow, its shadow
  and what hangs on it, so that nothing wrong can be copied. The painter sees the hole, and beside it how it was.
- **Something is soft, cut off or broken,** mostly where a close painting ends. Then only the broken joints are wiped,
  in strips 4 to 14 map units wide (`empty`), and the rest is painted once more, only clearer.

1. Describe the spot in [`mends.toml`](mends.toml), at first only its middle and how wide the window is, and look at it.
   Read the outlines off its ruler, and look again:

   ```toml
   [corner-tower]
   at = [62, -272]
   side = 112.5
   mask = [[[61, -255], [67, -246], [72, -246], [79, -255], [82, -276], [47, -297], [44, -283], [66, -267]]]
   say = "In the hole stands the corner tower of a dark city wall. In the second picture it leans to the left …"
   ```

   ```bash
   uv run map/mend.py look corner-tower
   ```

   The fault should fill a third to a half of the window. Its outer sixth has to stay free on every side, for there a
   take is measured. Let the outline run through mist, water, rock, grass or a plain wall, never through another
   building, a face or a trunk. Where it has to cross a road or a wall, let it do so at a right angle and where that is
   right.
2. `say` tells the painter all that is in the hole, from top to bottom, and only what the pictures show: what was wrong
   and how it has to be, and what meets what at the border. Say what a soft shape is, or it becomes mist.
3. Have it painted. **Every take costs money**, so look at one before you ask for another:

   ```bash
   uv run map/mend.py cut corner-tower
   ```

   ```bash
   uv run --env-file ../../../.env map/mend.py paint corner-tower
   ```

   They go to `originals/takes/map`, and are kept there. With `2` behind it there are two takes in the end, for those
   that are there already count. A take belongs to what its painter was told and shown. So once you have cut the window
   anew or changed the words, the old ones count no more.

4. Look at it in its place, before and after:

   ```bash
   uv run map/mend.py lay corner-tower 1
   ```

   It is good if what leaned is upright and what was broken runs through, if nothing is doubled, smeared or cut off, if
   the design is still the old one, and if its light, its lines and its sharpness are those around it, so that nobody
   finds the outline. `left over` should be below 2.5 pixels. If only the rim is wrong, change `lay` or `band` and lay
   it once more. After three takes that fail, leave the spot as it is.
5. Write it into the painting, and then cut its tiles with the command that this prints:

   ```bash
   uv run map/mend.py commit corner-tower 1
   ```

6. Let all follow that is made from these tiles, in this order:

   | Where the spot lies | What to run |
   | --- | --- |
   | where there is water, mist, a lamp or a thing that moves | [its maps](maps/README.md#when-the-painting-changes) |
   | in the piece that the folded button shows (`THUMBNAIL` in `pictures.py`) | `uv run map/pictures.py thumbnail` |
   | around 神都洛阳, at the buried city, or at a coast before which the Kun leaps | the `make.sh` of [`veins`](../veins/README.md), [`city`](../city/README.md) or [`kun`](../kun/README.md) |
   | anywhere in the mortal world | `deer/make.sh land` and `army/make.sh land`, for the lands that [the deer](../deer/README.md) and [the army](../army/README.md) leave behind have tiles of their own, and from afar these show all of the world. Where `.daoyuan` is empty the first is `deer/make.sh body land` |
   | at the glacier between 北冥雪原 and 中央神州, from E -1242 to -339 and from N 1282 to 1789 | all of `army/make.sh` instead, for the ice falls as it is painted |
   | on the ground that the films of the deer show, from E 3300 to 5970 and from N 660 to 3300 | all of `deer/make.sh` instead, once [its own picture of that ground](../deer/untouched/README.md#changing-it) is cut out anew |

Repairs that overlap go one after the other: commit the first before you cut the next. A spot that had no close paint
has some afterwards, and new tiles with it.

- **A building that has to stand exactly somewhere needs a model.** Straightened by words alone it comes back as a flat
  front view. Draw it plainly, as solid shapes seen from where the map is seen, into `<name>-hole.png` after `cut`, and
  tell the painter that this is how it stands.
- Never leave stretched, mirrored or smeared paint for a painter to copy.
- A finer level fades out over the coarser one. What stands there has to be on both, or it turns to glass.
- The words in `mends.toml` have mended much of the painting with GPT Image, which was told by a mask where the hole is.
  Nano Banana takes none, so now they say it. With that painter they have not been tried yet.

## The originals

`kit/fetch.sh map` fetches them with [those of the maps](maps/README.md#the-originals). Most of the painting can
only be recovered from these sheets. The three pieces above can be made again from their own originals.

| Original | What it is |
| --- | --- |
| `painting` | the painting, sheet by sheet |
| `open-sea.npz` | how much each spot of the mortal world is open sea and no coast, on the pixels of level 0. It was measured before the coasts were painted closer |
| `bones.npz` | how much of each spot is bone or rubble of the dragon: 2048 pixels for the 2500 map units from E -1250 on, and from N -2450 on southwards. [The ruin](../dragon/ruin/README.md) writes it here, with what `maps/ruin` holds |
| `wanderer.webp` | 天机阁 as a painter made it, with nothing behind it ([`paintings.toml`](paintings.toml)) |

The two masks are kept as numbers. Rounded to bytes they would move single pixels of the tiles by a step.

## What was learnt

- **From afar the brush sees 320 pixels around a tile.** That is 500 map units on level 3 and 4000 on level 0, so a
  repair changes tiles that do not show it at all, by a hair. `--over` finds them all.
- A single step of 255 before packing changes a tile by as much as packing itself does, though nobody sees it. So the
  programs reckon as those did that cut the tiles first, down to their rounding.
