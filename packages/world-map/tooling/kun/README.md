# The sea of the Kun

The water of the leap and of the dive is designed wave by wave, and a program draws every picture of it anew. Nothing in
it is simulated and nothing is a painting that is moved: each wave has a form, a place and a time that were chosen for
how they look. The films of that are what the map plays around the living Kun. What the map does with them stands in the
[README of the package](../../README.md#the-kun). This makes both films anew, in about four minutes:

```bash
kun/make.sh
```

The same sources give the same films to the byte, on the same machine.

**The water does not follow the leap by itself.** From the map these programs take where the Kun crosses the sea and
when each film begins (`BREACH`, `SOUND` and `WATERS` in `life/kun.ts`), where the films lie and how their sheets are
laid out (`SEAS`, `FILMS`, `SHEETS`), how steeply one looks down (`TILT`), and the coast. After a change there run
`make.sh`. But they never read the leap itself (`LEAP`). Where a wave stands beside the body, when it rises and what of
it lies before the Kun was chosen by hand for the leap as it is now. So whoever changes that has to design
[`breach.ts`](water/breach.ts) and [`dive.ts`](water/dive.ts) anew. Without that `make.sh` writes the same films once
more, and the water no longer fits the body.

| Step | From | To |
| --- | --- | --- |
| `coast.py` | `sea.webp` and the tiles | `coast.f32`: how near the land is that hides water |
| `water/bake.ts` | that, what the map knows of the film, and the waves in `water/breach.ts` and `water/dive.ts` | `sheets`: the film, picture by picture |
| `films.py` | the sheets | `kun-breach` and `kun-dive`, in all the forms that [`kit/films.py`](../kit/films.py) packs |
| [`body`](body/README.md) | four paintings of the Kun | `kun.avif` and `kun-deep.avif`: the Kun itself, and what shows of it in the deep. It has a `make.sh` of its own |

Each of the first three takes `breach` or `dive` and makes only that film.

## The goal

Four designs, which the owner of the map chose, say what the water has to look like: `painted-leap`, `inked-leap`,
`painted-crown` and `inked-crown`. **Put the map beside them at full size**, the leap at 3.3 seconds and the dive at
10.9. The waves of these two moments were traced in them, strand by strand, and the colours in
[`common.wgsl`](water/shaders/common.wgsl) were measured there.

`kit/fetch.sh kun/designs` fetches them. The film build needs only the tracings. GPT Image
painted them, so none of them can be made again as it is; [`paintings.toml`](paintings.toml) holds the prompts.

### Tracing the two crests

From [the tooling folder](../README.md#running-them), with the four designs present, run

```bash
uv run kun/guides.py
```

[The guide maker](guides.py) writes four close views and two grids to `.daoyuan/world-map/kun/guides`.
On the inked designs the grid counts east and up in map units from the crossing, as in
[`Seen`](water/numbers.ts). Each line is 100 units from the next. The historical framing stays with the
designs even if the camera or the leap changes.

[`originals/kun/studies`](../originals/kun/studies) holds the two full views with the hand-drawn waves
and the corresponding views of the sea alone. Fetch them with `kit/fetch.sh kun/studies` to check placement
against the ice. These are later reference frames. The earlier simulated films shown to the painter are gone.

## Changing the water

What there is in a film, and when, stands in [`breach.ts`](water/breach.ts) and [`dive.ts`](water/dive.ts). Single
moments are drawn in a few seconds, on the plain sea, and written to `.daoyuan/world-map/kun/breach/looks`. They need
what `coast.py` has worked out for that film.

```bash
pnpm exec tsx kun/water/bake.ts look breach 2.6 3.3 4.2
```

Then make the film and look at it in the map with [`testing/stage`](../../testing/stage/stage.ts), for only that shows
how the water goes with the Kun.

- **A wave** (`wave`) is told by its outermost strand, which lies in the light, and its innermost one: four spots each,
  as they are seen in the picture at its greatest moment. `life` says how many seconds after the press it leaves the
  sea, stands highest, begins to fall and is gone. `rolls`, `over` and `radius` say where its crest goes, how far and
  how wide. `gathered` lets it run out in a tongue, and `merges` how far up its sides are lost in the water beside it.
  `PLAIN` has what a wave is unless its design says otherwise.
- **A crown** (`Crown`) opens round a spot: a wall whose strands all lean outwards (`wallOf`), and out of its rim hooks,
  which are told by a bearing, or tongues (`tongueOf`), which are traced like any other wave.
- **Swells** and **wakes** (`Swell`, `Wake`) are what is left when a wave has gone: crescents and thin strokes that run
  outwards.
- `Sea` holds these for a film, and the thin rings, the dark water and the mist with them.
- `order` says what lies over what. All with `near` is before the Kun, and the rest behind it.

| In `water` | Holds |
| --- | --- |
| `breach.ts`, `dive.ts`, `brushes.ts` | what is designed: the waves of both films, and the strokes with which they are painted |
| `wave.ts`, `crown.ts`, `swell.ts`, `splash.ts`, `sea.ts` | where all of that is at a moment |
| `forms.ts`, `sizes.ts` | what the shaders are told |
| `artist.ts` and `shaders` | how a picture is drawn |
| `packer.ts` and `shaders/pack.wgsl` | how it becomes a sheet of the film |
| `bake.ts`, `studio.ts` | the program itself: in Node, and on the page that has the graphics card |

## How a picture is drawn

1. **The strands.** A wave is a sheet of 65 strands with 129 points each. The shader rolls its crest over, lays it in
   pleats and lets its edges swing, so that no outline is smooth (`layStrands`, `foldSheets`).
2. **The body.** It is light where its outer strands are and dark below the crest (`paintSheet`). Then some 700 strokes
   go over it and are carried up along the strands with the water (`BRUSHES`, `strokeCorner`). Most of them are ribbons:
   broad and translucent, with a light line along one unsteady edge, a dark gap beyond that, and lost towards the other.
   They lie on the sheet, so they bend with it and come together towards the crest.
3. **The foam.** Claws are chains of beads that hang on the crest and break out of the back of a wave, and among them
   ride round heads. All melt into one form (`foam.wgsl`, `layOver`). It is the same water, light blue within and with a
   thin bright rim.
4. **The breath of ink.** A wave darkens what is behind it a little. So it stands out before other water.
5. **The land** of the map hides what is behind it, and no water lies on it. Only a high crest reaches out over it
   (`seenBefore`).

A sheet of a film holds the picture, and what the map has to know besides (`pack.wgsl`): how much the water covers, how
far each spot lies within what is before the Kun, and the way of the water to the next picture. For that the moment
between the two is drawn as well. What is seen there tells how each spot moves and in which of the two it can be found.

## What was learnt

- **Do not simulate it.** The first sea was one of 96 million particles, then its forms were drawn with strokes, and
  then paintings were moved by its current. Each time the owner of the map found it poor beside the designs. A real sea
  has no composition: its waves are where they fall. The way out was to forget it, also as a guide for the timing.
- **Do not move paintings.** A painted wave is beautiful once. On its way there it has to be stretched, cut or faded,
  and that looks cheap. Pictures in between that a painter makes swim. Here every moment is a picture in its own right.
- **Trace the composition of the design first**: which wave stands where, which way its lines run, what covers what.
  Waves that were only like those of the design stood there as cones and petals. In it the water runs round in a bowl
  and then turns up, and that made the difference. No brush makes up for a wrong form.
- Judge it with the Kun and the map around it, never the water alone. Half of a wave may be hidden behind a fin.
- Lines of one width and one distance are hair, whatever they follow. Water is ribbons of very unlike width, light and
  dark ones in bands, each with one clear line and one side that is lost.
- White foam is whipped cream. It has to be as translucent as the water, and bright only at its rim.
- A crown of single hooks is a flower. It needs one wall round the whole ring, torn along its rim, out of which tongues
  of unlike length break away.
- Every wave needs water at its foot, or it hangs there like a curtain.
- Light paint that thins out over the dark sea turns grey. What fades has to get blue as it does (`going`).
- A wave that is drawn out of the sea from below looks like cut paper at first. It is born whole and small and grows in
  all directions. When it goes, first its body fades and then stroke after stroke gets thin. Nothing dissolves.
- Every crest gathers way and comes to rest (`surge`). One that starts at full speed goes farther between two pictures
  than the map can follow, and it jumps.
- The water has to hide where the Kun comes out of the sea, at every moment. A fin that ends in a straight line there
  shows that it was cut.
- The map takes what covers less than half for the soft edge of foam. Mist and thin water have to be told above that
  (`coded`), or they are not seen at all.
- A graphics card divides fast and not exactly: 1504 / 188 came out a hair above 8, and a row too many was read. What
  counts pixels is worked out before and told to the shader (`Packing`).
- A stroke takes its light from the sheet right below it. Where that is seen edge-on, the last digit decides which of
  its sides shows. So when anything else compiles the shaders or runs them, single strokes come out a little lighter or
  darker: the films are the same to the eye then, but not to the byte.
