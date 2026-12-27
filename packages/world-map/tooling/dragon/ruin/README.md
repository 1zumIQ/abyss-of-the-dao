# The ruin of the dragon

What tens of millions of years have left of a dragon across 南离火洲, painted into the land. How it came about is told in
five steps in the [README of the package](../../../README.md#the-dragon-of-南离火洲). This does it anew in about two
minutes, from the land as it was before to every level of [the painting](../../map/README.md):

```bash
dragon/ruin/make.sh
```

With a folder behind it the pieces of the painting go there instead, to look at them first. Once they are in the
painting, cut its tiles anew:

```bash
uv run map/tiles.py --over -1155 -3739 1152 -2655
```

## How it is painted

Hand and painter take turns. A program lays down where everything belongs, a painter finishes that, and the next program
takes the finished paint over into the land. So a program ends with what the next painter is shown.

| Step | What it does | Who paints then |
| --- | --- | --- |
| `design.py` | takes the bones out of the design, without its grain, and lays them on the land | `whole` |
| `bury.py` | lets the ruin sink into dunes and heaps of ash. What they cover is gone | `tail`, `bend`, `ribs`, `neck`, `skull` |
| `windows.py` | joins these five windows to the land, and gives the dunes the tone of the ground that was there | |
| `foreleg.py` | buries the hand of the foreleg as well, and joins what became of that | `foreleg`, `rubble` |
| `tail.py` | lays the tail and a stump on the spine anew, out of worn bones from the neck and the back | `tail-west`, `tail-tip`, `tail-east`, `stump` |
| `finish.py` | joins these to the ruin, and finds out where all of it is new | |
| [`map/levels.py`](../../map/levels.py) | puts what is new into every level of the painting | |

`placed.toml` holds all that was placed by hand: the dunes and heaps, the outlines of the bones that were cut out, and
where each of them lies in the tail. It is told in pixels of the stage of [`skeleton.py`](../skeleton.py), which has the
bones of the whole dragon as geometry. `stage.py` says where that lies on the map, `ash.py` lays the ash, and
`pieces.py` cuts bones out and sets them down. How a window is joined to the land (`kit/joining.py`) and what the land
was before (`kit/piece.py`) is shared with [the land over the deer](../../deer/untouched/README.md).

Only the difference to the land before is added to the painting, so all else stays as it was painted, to the pixel. The
levels 6 and 5 get paint of their own, which goes on around the ruin until it has faded out over level 4. The levels 4
and 3 get the same picture made smaller.

The programs of the map have to know three more things of the ruin, and find them among the originals of the map: what
keeps its contrast from afar (`bones.npz`), where no lava runs and no mist hangs any more (`cover.webp`), and where lava
still glows (`glow.webp`). `levels.py` puts them there together with the paint (`tells` in `placed.toml`).

## Changing it

1. Change `placed.toml` and run `make.sh` with a folder. What the painters are shown then lies in
   `.daoyuan/world-map/dragon/ruin` as `<painting>-before.webp`. Look at it: what the hand lays down has to be right
   before anybody paints it.
2. **A painting belongs to what its painter was shown.** So have every window painted again in which that has changed,
   and those of the later steps that show any of it:

   ```bash
   uv run --env-file ../../../.env kit/paint.py dragon/ruin skull 2
   ```

3. Copy the take that you choose to `originals/dragon/ruin/skull.webp`, and run `make.sh` with the folder once more.
4. Look at it from close by, and from afar as the map shows it. Then run `make.sh` without a folder, cut the tiles, and
   make [the maps of what moves](../../map/maps/README.md) anew. The ruin takes the place of all that lies there, so what
   was mended in it since is lost.
5. **The fire has to follow** ([`dragon`](../README.md)), for it was painted and traced on the ruin as it is now. Cut
   `skull` and `ruin` out anew and have the light on both painted once more. On the new skull trace the outlines in
   `socket_of_skull.py`, and lay the beds in `fire/eye.ts` where its eye and its brow are. On the new tiles trace the
   `ridges` along which flames stand, the `eye`, and the line around all of it (`DRAGON` in `src/ui/art/dragon.ts`).

**Another form needs another whole dragon.** Start with the [coloured model and the first paintings](../studies/README.md).
Change the bones in `../skeleton.py`, fit the body and tail, and keep the resulting `design-before.webp` as
`design-guide` here and `body.webp` in the parent folder. Then all begins anew with `design`, for what stands in
`placed.toml` was placed over this dragon. Of the fire the `threads` and the `spine` follow as well.

## The originals

`kit/fetch.sh dragon` fetches them with those of the fire, and `kit/fetch.sh map` the painting. The [early studies](../studies/README.md)
also make the guide and the material sample from their sources.

| Original | What it is |
| --- | --- |
| `land-4`, `land-3` | the land before the dragon on these two levels, without the light of the map. Nothing had been painted closer there, and the painting does not have it any more |
| `design-guide` | the exact 2048 by 1232 cut of the whole dragon shown to the painter of `design` |
| `design` | what ages have left of the dragon, by GPT Image. It says where bones and rubble lie, and none of its paint shows |
| `whole` | the ruin over that design, all of it in one picture |
| `tail`, `bend`, `ribs`, `neck`, `skull` | five close windows of it after it was buried |
| `foreleg`, `rubble` | two takes of one window: the buried hand comes from the first, some lumps of stone from the other |
| `tail-west`, `tail-tip` | two takes of the western half of the tail, the second for its last bones |
| `tail-east`, `stump` | the eastern half, and the stump on the spine above the ribs |
| `material` | a piece of a take that was turned down. It showed the painters of the five windows what worn bone looks like |

[`paintings.toml`](paintings.toml) holds what the painters were told and shown.

## What was learnt

- **Never a model.** The first skeleton was whole, clean and even, and was turned down for that. Before you show
  anything, look at it from close by for what is still regular: a row of equal vertebrae, one straight cone.
- Where something regular is left, no words about erosion help. Take it away, let the old ground come back, and lay worn
  pieces of the finished parts there one by one: turned, shrunk, sunk, with gaps. Painted over with a finished part
  beside it to go by, that was right at the first try.
- A painter takes the grain of a picture for a weave and paints it as cloth. So the grain of GPT Image has to be out
  before anybody paints over it, and the forms have to stay (`without_grain`).
- Bury by hand, and give each dune a crest of its own. What is buried is gone, so nobody completes it.
- Say what a soft shape is: "a real dune of fine ash, solid ground, not fog". Otherwise it becomes mist.
- Nano Banana leaves what it is shown in its place, to a fifth of a pixel of 1200. So one scale and one shift lay a
  window back, and it never needs a bend. But it adds bones unless that is forbidden in so many words, and it takes over
  shapes from a second picture unless it is told to take only the surface.
- It paints ash as if it were sand. So the dunes get most of their broad tone back from the ground that was there, and
  the bones keep their own.
