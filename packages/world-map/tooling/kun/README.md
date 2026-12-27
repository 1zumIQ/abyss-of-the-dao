# The sea of the Kun

The water of the leap and of the dive is designed wave by wave, and a program draws every picture of it anew. Nothing in
it is simulated and nothing is a painting that is moved: each wave has a form, a place and a time that were chosen for
how they look. The films of that are what the map plays around the living Kun. What the map does with them stands in the
[README of the package](../../README.md#wonders). This makes both films anew, in about three minutes on a Mac with
Apple silicon:

```bash
packages/world-map/tooling/kun/make.sh
```

`make.sh dive` makes only the one. **It is needed after every change to the leap in `life/kun.ts` or to `WATERS` in
`art/wonders.ts`**, or the water no longer fits the body. The same sources give the same pictures to the byte.

| Step | From | To |
| --- | --- | --- |
| `leap.ts` | the leap in `life/kun.ts`, the films in `art/wonders.ts` | `leap.json` |
| `coast.py` | `sea.webp` and the tiles | `coast.f32`: how near the land is that hides water |
| `water bake` | both, and the waves in `water/Breach.swift` and `water/Dive.swift` | `sheets`: the film, picture by picture |
| `films.py` | the sheets | `kun-breach` and `kun-dive`, as `.webm` and `.mkv` |

## The goal

Four designs, which the owner of the map chose, say what the water has to look like: `painted-leap-1`, `inked-leap-1`,
`painted-crown-1` and `inked-crown-1` in `.daoyuan/world-map/kun/takes`. **Put the map beside them at full size**, the
leap at 3.3 seconds and the dive at 10.9. The waves of these two moments were traced in them, strand by strand, and the
colours in `water/shaders/common.metal` were measured there.

## Changing the water

What there is in a film, and when, stands in [`Breach.swift`](water/Breach.swift) and [`Dive.swift`](water/Dive.swift).
Single moments are drawn in a second or two, on the plain sea, and written to `.daoyuan/world-map/kun/breach/looks`:

```bash
.daoyuan/world-map/kun/water look breach 2.6 3.3 4.2
```

The program has to be built again after a change to its Swift sources, as `make.sh` does it. The shaders are read anew
each time. Then look at the film in the map with [`testing/stage`](../../testing/stage/stage.ts), for only that shows
how the water goes with the Kun. `films.py breach FOLDER` packs a film into another folder.

- **A wave** (`Wave`) is told by its outermost strand, which lies in the light, and its innermost one: four spots each,
  as they are seen in the picture at its greatest moment. `life` says when it leaves the sea, stands highest, begins to
  fall and is gone. `rolls`, `over` and `radius` say where its crest goes, how far and how wide. `gathered` lets it run
  out in a tongue, and `merges` how far up its sides are lost in the water beside it.
- **A crown** (`Crown`) opens round a spot: a wall whose strands all lean outwards, and out of its rim hooks (`hook`),
  which are told by a bearing, or tongues (`tongue`), which are traced like any other wave.
- **Swells** and **wakes** (`Swell`, `Wake`) are what is left when a wave has gone: crescents and thin strokes that run
  outwards.
- `Sea` holds these for a film, and the thin rings, the dark water and the mist with them.
- `order` says what lies over what. All with `near` is before the Kun, and the rest behind it.

## How a picture is drawn

1. **The strands.** A wave is a sheet of 65 strands with 129 points each. The shader rolls its crest over, lays it in
   pleats and lets its edges swing, so that no outline is smooth (`strands`, `folds`).
2. **The body.** It is light where its outer strands are and dark below the crest (`sheet_fragment`). Then some 700
   strokes go over it and are carried up along the strands with the water (`BRUSHES`, `stroke_vertex`). Most of them are
   ribbons: broad and translucent, with a light line along one unsteady edge, a dark gap beyond that, and lost towards
   the other. They lie on the sheet, so they bend with it and come together towards the crest.
3. **The foam.** Claws are chains of beads that hang on the crest and break out of the back of a wave, and among them
   ride round heads. All melt into one form (`foam`, `lay`). It is the same water, light blue within and with a thin
   bright rim.
4. **The breath of ink.** A wave darkens what is behind it a little. So it stands out before other water.
5. **The land** of the map hides what is behind it, and no water lies on it. Only a high crest reaches out over it
   (`seenBefore`).

A sheet of a film holds the picture, and what the map has to know besides (`pack`): how much the water covers, how far
each spot lies within what is before the Kun, and the way of the water to the next picture. For that the moment between
the two is drawn as well. What is seen there tells how each spot moves and in which of the two it can be found.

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
- Every crest gathers way and comes to rest (`Wave.surge`). One that starts at full speed goes farther between two
  pictures than the map can follow, and it jumps.
- The water has to hide where the Kun comes out of the sea, at every moment. A fin that ends in a straight line there
  shows that it was cut.
- The map takes what covers less than half for the soft edge of foam. Mist and thin water have to be told above that
  (`coded`), or they are not seen at all.
- The numbers of a film are not light. A film that calls its colours bt709 is bent by browsers on the way. Named sRGB,
  all of them give the same.
