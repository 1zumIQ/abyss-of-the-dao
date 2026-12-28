# The sea of the Kun

The water of the leap and of the dive is designed wave by wave, and a program draws every picture of it anew. Nothing in
it is simulated and nothing is a painting that is moved: each wave has a form, a place and a time that were chosen for
how they look. So has the sea on which they stand: it sinks where the Kun goes down, is pushed up round that and rolls away
in swells. The films of that are what the map plays around the living Kun. What the map does with them stands in the
[README of the package](../../README.md#the-kun). This makes both films anew, in about five minutes:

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
10.9. The waves of these two moments were traced in the painted ones, strand by strand, and so was how light the water
is along each. The colours in [`common.wgsl`](water/shaders/common.wgsl) were measured there. What comes before and
after was designed in the same hand: how the head breaks through, how the waves fall, how the sea closes over the pit
that the dive has left, and the burst that shoots up where it meets.

`kit/fetch.sh kun/designs` fetches them. Only `tracing.py` and `guides.py` need them, and no step above. GPT Image
painted them, so none of them can be made again as it is; [`paintings.toml`](paintings.toml) holds the prompts.

### The first tracing

[`guides.py`](guides.py) recovers the views on which the first waves of both crests were traced: four close views and two
grids over the inked designs, in `.daoyuan/world-map/kun/guides`. From [the tooling folder](../README.md#running-them) run

```bash
uv run kun/guides.py
```

Its grid counts east and up in map units from the crossing, as in [`Seen`](water/numbers.ts), with a line every 100 units.
The historical framing stays with the designs even if the camera or the leap changes. The waves of today were traced in the
painted designs with [`tracing.py`](tracing.py), which follows the map's own camera. Use that one for
[new waves](#changing-the-water).

[`originals/kun/studies`](../originals/kun/studies) holds two full views with those first waves, and the same views of the
sea alone. Fetch them with `kit/fetch.sh kun/studies` to check placement against the ice.

## Changing the water

What there is in a film, and when, stands in [`breach.ts`](water/breach.ts) and [`dive.ts`](water/dive.ts). Go round in
this circle, which takes seconds:

1. Draw single moments on the plain sea. They go to `.daoyuan/world-map/kun/breach/looks`, and need what `coast.py` has
   worked out for that film.

   ```bash
   pnpm exec tsx kun/water/bake.ts look breach 2.6 3.3 4.2
   ```

   With `bare` at its end this shows nothing but the form of the sea itself, lit like clay. **Get that right first.** What is
   wrong with it is seen there at once, and no paint makes up for it.

2. Draw a few pictures of the film, here two at 3.3 seconds and two at 4.2, and see them round the Kun as the map would
   show them, before anything is packed. Only that shows how the water goes with the body. A picture that was not drawn
   shows no water.

   ```bash
   pnpm exec tsx kun/water/bake.ts breach 63 65 90 92
   ```

   ```bash
   pnpm exec tsx ../testing/stage/stage.ts look kun 3.3 4.2 drawn
   ```

3. Draw all of it, and have `pops.py` look for what appears or vanishes from one picture to the next. It once found
   whole waves that were gone in a single step, where sheets of chosen moments had shown nothing.

   ```bash
   uv run kun/pops.py breach
   ```

**To trace another wave**, lay a grid over the design with `uv run kun/tracing.py grid`, read off where its strands go,
and write them into [`leap.json`](water/leap.json) or [`crown.json`](water/crown.json) with any light. Then
`uv run kun/tracing.py light leap` reads the light of all of them.

What it is made of:

- **A sheet** (`Sheet`) is a thin skin of water: strands from one side to the other, each from where it leaves the sea
  to where it is torn. `life` says when it comes, stands highest, begins to fall and is gone. `sides` are torn, and at
  `merges` it is lost in single strokes, for a wave has one clear edge and one that belongs to the water beside it.
  `torn` is how far down it is torn at its end, and `lace` whether to rags, as in the leap, or round open eyes, as in
  the crown.
- **It comes in one of three ways.** Most runs up along its strands. What `opens` runs outwards with its foot as well.
  And what `swells` is there as a whole from the beginning, small, and grows stroke by stroke. A sheet may also ride
  (`rides`) on another one wherever that goes.
- **It goes in one way.** As soon as it has stood long enough all of it falls into the sea, its crest rolls over, and it
  is torn on and on (`spent`), from its end down to its foot: eyes open in it until only threads are left. A wall round
  which the water runs `stands` on its last strand and falls below that. Only what `lies` on the sea stays there.
- **Tongues** are narrow sheets that are told by their middle. `bundle` makes several strings of one that part towards
  their ends, and `fingersOn` lets small ones run out of a crest and curl over. Told `on` a sheet they grow out of it
  where they were traced beside it. Then they rise and fall with it, and are gone when it is torn away under them.
- **A crown** (`crownOf`) opens round a spot like a bud: one thin low wall all round, and tongues of unlike length that
  break out of it. If it is `closed` at first the sea swells up there before it breaks open.
- **Sprays** are the drops off a crest, and **mists** are washes of thin ink.
- **Pools** are the sea itself, which rises and sinks round a few spots. `swells` go out from there: a shoulder of water all
  round, and waves on it that lie over each other like scales. A `pit` is where it sinks. Its water slides down in folds,
  and when it closes a thick wave rolls in over its edge (`lip`), with `foam` behind it. A `mound` is where it swells up,
  over the head of the Kun and before the burst. And `chops` tells how high the small waves are that lie on everything.
- **Waists** say where the leaping Kun goes through the sea. The water lies before it from there on, is piled up against it
  and foams round it. At first the swollen sea still clings to its head and lies before that to both sides. They were
  measured on the leap.
- `order` says what lies over what. All with `near` is before the Kun, and the rest behind it.

| In `water` | Holds |
| --- | --- |
| `breach.ts`, `dive.ts` | what is designed: all that there is in both films |
| `leap.json`, `crown.json` | what was traced in the designs |
| `pools.ts` | how the sea itself is stirred at a moment |
| `sheet.ts`, `tongues.ts`, `crown.ts`, `drops.ts`, `sea.ts` | where all that stands on it is then |
| `forms.ts`, `sizes.ts` | what the shaders are told |
| `artist.ts` and `shaders` | how a picture is drawn |
| `packer.ts` and `shaders/pack.wgsl` | how it becomes a sheet of the film |
| `bake.ts`, `studio.ts` | the program itself: in Node, and on the page that has the graphics card |

## How a picture is drawn

1. **The body of the sea** (`heights.wgsl`): how high it stands at every spot, now and half a picture before and after that.
   It is drawn as a surface, so a swell hides what lies behind it, and what falls sinks into the sea as it stands there.
2. **Its light** (`lights.wgsl`): every wave glows below its crest and has a dark foot, a slope is lighter towards the
   north-west, from where the map has its light, and a pit loses it all. The hairs of a brush are drawn out over this
   form, along the crests, and down from them where it is steep.
3. **The sea as the brush leaves it** (`surface.wgsl`): broad marks, each of which takes its light from where its middle
   lies, as a painter looks once for every stroke. Over them the hairs, broken lines of light on the crests, and foam. The
   lace of that is told where it lies on the sea in the end, and it is on its way there with the edge behind which it comes.
4. **The skin.** A net of a few strands is laid out as a surface (`layStrands`). It goes on beyond the end for which its
   strands were traced, so that water can run out there in points. Where it lies behind itself up to three of its
   surfaces are painted, one behind the other, for one sees through water.
5. **What of it is there** (`paintSheet`) is decided by how far within its outline each spot lies. That is worked out
   from smooth waves which the water carries along and draws out, so rags, eyes and strings are never cut and never
   jump. The same distance gives the thin bright line along every torn edge.
6. **The brush** (`strokesOn`): broad strokes over each other like tongues of a flame, each with a pointed clear tip and
   a lost tail, first of water and then of foam. Bright veins run through them, drawn out long by the water, and closest
   where that thins out. At its foot every stroke comes out of the dark of the sea.
7. **The breath of ink.** A layer darkens what is behind it a little. So it stands out before other water.
8. **The land** of the map hides what is behind it, and no water lies on it. Only a high crest reaches out over it
   (`seenBefore`). The sea itself is seen wherever the map shows sea, so its swells rise behind an iceberg.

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
  Waves that were only like those of the design stood there as cones and petals. No brush makes up for a wrong form.
- Judge it with the Kun and the map around it, never the water alone. Half of a wave may be hidden behind a fin, and
  what the fin has hidden stands there bare when it is gone.
- **Water is a skin and no tube.** The second sea was made of rolled sheets with grooves, solid from end to end, and
  foam hung on them in claws. It was in every place where the design has a wave, and still it looked like hair, like
  icing and like mushrooms that stand apart. What makes water of it: one sees through it, it is torn at its end, one of
  its sides is lost in the water beside it, and its finest strings are a hundredth as wide as its waves.
- **The fall of a wave is half of it.** For a while all waves stood there and then faded, first a frozen sculpture and
  then a ghost. A wave falls as soon as it has stood, all of it and not only its top. It is torn to lace on the way, and
  what has come down stays on the sea as foam.
- **One thing brings on the next.** The crown falls, the sea floods in over the pit behind a white edge, where it meets
  it swells up, and that breaks open as the burst. Each of these by itself looked like an effect.
- **The sea is no floor.** For long only what was thrown up had a body. The great crown stood round a flat dark disc, nothing
  stirred outside it, and the owner of the map saw at once that this cannot be. Whatever goes into water moves all of it:
  it sinks there, is pushed up round that, and rolls away.
- Swells in whole rings are ripples in a pond, and many of them the grooves of a record. The sea is made of arcs that lie
  over each other, of unlike height, in flocks with quiet water between them. And it calms down soon: two or three rings,
  and then the dark. While all of them were bright the sea was a plate that lay on the map.
- Thin even lines on the crests are orbits. They have to waver, to break off, and to thin out at both ends. White strokes
  that hang down in the pit are teeth, and hairs that run across a crest are fishbones.
- Nothing has fallen in before something comes up, so there is no hole in the sea. It swells up itself, glowing and white at
  its top, and the head comes out of that. A film of water over the head was a jellyfish, an umbrella and a curtain, and
  foam with clear outlines on the dark mound a paperweight.
- What falls into the sea sinks: the waterline climbs up on it. While it only faded there a grey film was left.
- What is raised has to be asked where it is seen, not what lies under it. While the swells were asked whether they stand on
  land every iceberg cut its own outline out of the wave behind it.
- What grows out of a crest has to fall with it. Tongues that were told only where they are seen stayed in the air like
  eyebrows, and without them the bare fold of the wave was a straight line.
- A wave with two clear sides is an arm, and one of even width a tentacle. Several strings that part are water.
- Lines of one width and one distance are hair, whatever they follow. Strokes have to be short beside the wave, broad,
  and of very unlike lightness: near white, turquoise and a dark blue side by side. Deep water stays quiet, and all
  detail goes where the water breaks.
- The colours of the design are far more blue than one thinks, also in its lights. Cream and grey make plastic of it.
- A column of single waves is a bouquet, and a jet of even width a pipe. The burst after the dive became water when it
  was a crown like the others, only narrow and tall.
- Every wave needs water at its foot, or it hangs there like a curtain, and a crown in too clean a ring is a garden
  fountain. Light feet are icicles.
- Veins of foam have to follow the water. Where they cross it they are worms.
- Whatever begins has to begin somewhere: a finger comes when its wave has reached it, and low water spreads from under
  what stands there already. A stroke that starts by itself on the open sea is a feather.
- Foam on the sea with eyes of one size is camouflage. It needs drifts, clear water between them, small eyes in what is
  thick, and threads of unlike width. Lace that is told round the middle of a ring is drawn out into dashes far from
  that.
- The sheet has to go on beyond the end that was traced. Without that every tip was cut straight, and one could not say
  what was wrong with it.
- Light paint that thins out over the dark sea turns grey. What fades has to get blue as it does (`going`).
- Every crest gathers way and comes to rest (`surge`). One that starts at full speed goes farther between two pictures
  than the map can follow, and it jumps.
- The water has to hide where the Kun comes out of the sea, at every moment. A fin that ends in a straight line there
  shows that it was cut. The stage shows the bare Kun when `sheets` is empty and it is asked for what was `drawn`.
- The map takes what covers less than half for the soft edge of foam. Mist and thin water have to be told above that
  (`coded`), or they are not seen at all.
- A graphics card divides fast and not exactly: 1504 / 188 came out a hair above 8, and a row too many was read. What
  counts pixels is worked out before and told to the shader (`Packing`).
