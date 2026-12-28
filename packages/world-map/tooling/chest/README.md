# The glutton coffer of 陨圣乱墟

With the [originals](../README.md#originals) present, run these from the repository root. The first makes the four
AVIFs, or puts them into the folder given to look at them there first. No painter is called.

```bash
packages/world-map/tooling/chest/make.sh
pnpm exec tsx packages/world-map/testing/stage/stage.ts look chest 1.6 2.7 7.4 11.3 14.9 18.6 22.2 26.3 at=5659.6,164.2,17.4
pnpm exec tsx packages/world-map/testing/stage/stage.ts film chest -1 31 1120x560x1 at=5659.6,164.2,17.4
```

| Sheet | What it holds |
| --- | --- |
| `chest-quiet.avif` | What a quiet map shows: the boots that swing, two drawings for the pointer, the sister who waits, and how much the grass before the paws hides |
| `chest.avif` | The coffer with whoever hangs in it or pulls at her, 192 drawings |
| `chest-sisters.avif` | Both sisters on their own, 137 drawings |
| `chest-bed.avif` | The ground from the second rib to the ruined hall |

## The drawings

Nano Banana 3 painted all of them, in two steps. [The prompts](paintings.toml) are for another take.

1. **Key sheets** of twelve drawings each, on plain magenta. Every one was shown `stuck`, so the coffer keeps
   its place in each cell. The painter is told about the movement, never about speed lines.
2. **In-betweens.** [`gaps.py`](gaps.py) lays finished drawings out on a sheet with empty cells between them, by
   [`between.toml`](between.toml), and the painter fills the gaps. It keeps what is there to within a pixel or two, and
   what it adds lies on the way from the one drawing to the next. Told in words alone it repeats a pose or leaps over one.

A sheet of in-betweens is used as a whole, with its copies of the key drawings. The line changes a little from sheet to
sheet, and inside a movement that would flicker.

[`cels.py`](cels.py) takes the magenta out again and cuts the sheets. [`stand.py`](stand.py) finds the near corner of the
coffer in every drawing, so that it stands on the same spot to a twentieth of a pixel, and the soles, the seat or the
middle of the sisters. [`traced.toml`](traced.toml) has what only the eye can tell. [`runs.toml`](runs.toml) lists the
drawings in the order of the map's sheets, and [`sheet.py`](sheet.py) packs them. It refuses if `CHEST_SHEET` in the
[map's own code](../../src/ui/art/chest.ts) counts otherwise.

They were painted 4992 pixels wide and are kept half as wide, which is still four times finer than the map shows them.
All originals of the scene are 17 MB. What was not chosen [stays out of the repository](../README.md#originals).

Two runs are played backwards with something changed in them, which `sheet.py` puts together from neighbouring drawings:
the tongue that whips back leaves an empty hand, and as the sister straightens up the talisman stays where it sticks.

**Before adding a drawing** look at it between its neighbours, enlarged. These went wrong most often:

- a figure larger or smaller than in the other sheets (see below)
- a boot in the hand and the same boot still on the foot
- coins in the air at another place in every drawing. They are cut away, and the map throws its own.

## One scale for both sisters

温月清 is 1.69 m tall and 温小暖 1.42 m, and both are slender. A painter keeps to none of that. The same figure came out up
to a tenth larger or smaller from sheet to sheet, and the younger sister got a head larger than her sister's and a pack as
large as herself. On the map all drawings share one scale:

| In map units | 温月清 | 温小暖 |
| --- | --- | --- |
| to the crown, standing | 2.89, and 3.08 with her knot | 2.45 |
| head, from crown to chin | 0.58 | 0.575 to 0.6 |

- Where all of a drawing is too large or too small, `size` in `traced.toml` says how much.
- Where that is so only of the younger sister, or of her head and pack, [`build.py`](build.py) takes her apart along the
  outlines in [`build.toml`](build.toml) and lays the parts back smaller. What they covered comes from a drawing in which
  nobody stands before the coffer, or goes on from the paint beside it. Those are 39 drawings: her getting up, her run
  and her time at the lid. Everything else in them is as painted.

This shows one of them with its outlines, and beside it the finished cell:

```bash
cd packages/world-map/tooling
uv run --env-file ../../../.env python -m chest.build "lift 3"
```

**Measure the model sheet before the first drawing is painted.** Every later sheet repeats its proportions, and in words
alone the painter does not correct them.

## The ground

`before/ribs` is the published view at 48 pixels to a map unit. `bed` restores it without moving anything: it agrees with
the old view to half a pixel all over. Then the [guide](guides/lair.svg) says where the hollow, the board, the sword, the
hat and the shoe lie, and `lair` has them. [`ground.py`](ground.py) lays only [these](guides/cover.svg) into `bed` and
gives the whole the tone of the map. The tiles stay as they were, and the edges fade back into them.

If the ribs are ever repainted, take `before/ribs` anew and paint `bed` and `lair` again.
