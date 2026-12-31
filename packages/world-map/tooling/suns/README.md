# The pilgrim of 炎极仙域

With the [originals](../README.md#originals) present, run these from the repository root. The first makes the eight
AVIFs, or puts them into the folder given to look at them there first. No painter is called.

```bash
packages/world-map/tooling/suns/make.sh
pnpm exec tsx packages/world-map/testing/stage/stage.ts look suns -0.5 0.6 1.2 3.1 6.4 9 13.1 19.8 26 28.9 31.4 33.2 35 38 41.5 42.2 43 44.8 46.9 48.4 1440x900x1 at=856,7680,2.4
pnpm exec tsx packages/world-map/testing/stage/stage.ts film suns -1 53 1440x900x1 at=770,7740,0.7
```

The stage touches the left sun at once, the right one after 6.6 seconds and the middle one after 13.4. For any other
order give it a pointer with `way` and further touches with `again`.

| Sheet | What it holds |
| --- | --- |
| `suns-stone.avif` | The pilgrim as he is found, turned to stone. It is all that a quiet map loads |
| `suns.avif` | The pilgrim, 199 drawings |
| `suns-saddle.avif` | The low saddle between the two hills, with the flanks of both |
| `suns-light.avif` | How much a spot of it faces each sun: the left one in red, the middle one in green, the right one in blue |
| `suns-form.avif` | How far it is out of the mist in blue, how late the mist leaves it in green, and where melt breaks out in red |
| `suns-giant.avif` | The colossus with six arms |
| `suns-melt.avif` | How late melt gets to a spot of it in blue, how much brighter that is in the blaze of the suns in green, and what is an arm in red |
| `suns-arms.avif` | The 48 drawings in which its arms go up, those at our left alone |

GPT Image 2.6 painted the saddle and Nano Banana 3 everything else. [The prompts](paintings.toml) are for another take. All
originals of the scene are 4.4 MB.

## One hand

The first version was refused. A shelf of basalt lay over the valley before anybody had touched a sun, the pilgrim was drawn
with fine lines and flat washes, and the figure behind him was clean yellow gold. Each was well made, and none belonged to the
map. What helped with the figures:

- **Measure the land first.** Its median brightness here is .22 to .28 and its saturation .3. The golden figure had .55 and .79.
- **Show the painter pieces of the map** (`made/hand`, `made/spires`), as large as the figure is on its sheet, so that the
  strokes of both compare. The palace says how gold is painted here: black things with gold on their edges.
- **Darken the layout and wear it down.** The painter copies its lines, its bright red and its clean hem.
- **Ask for a small figure in a large painting**, put in with some forty strokes of a broad brush.
- `brushed` in [`cels.py`](cels.py) then lays every drawing down in patches as wide as the strokes of the map. Thin lines go
  and edges stay. The tones of the land come from the shader, which can so give him back his colour.

## The pilgrim

A painter alone gives a man another size, another cloak and another arm in every drawing. So the movement was made first,
and the painter only paints it.

1. **A clay man acts.** [`clay.py`](clay.py) builds him from pipes and shells, [`poses.py`](poses.py) has the key poses and
   says at which beats a drawing is made, and [`cloak.py`](cloak.py) lets the cloak hang from him by its weight, in the
   wind of the sun that he faces. [`perform.py`](perform.py) plays all runs one after the other, so that each begins with
   the cloak in which the one before has left it. A round and all that leads into it end in the same cloak.
2. **He is laid out flat.** [`guides.py`](guides.py) draws every pose in flat dark colours on magenta, by
   [`sheets.toml`](sheets.toml). Shown a figure with light and shade on it, the painter paints a figure of clay.
3. **He is painted over.** Every sheet is shown its layout and the [model sheet](../README.md#originals)
   (`originals/suns/model.avif`). The painter keeps each drawing in its place to a few pixels, and the man stays himself over
   all 16 sheets.
4. **He is cut out.** [`cels.py`](cels.py) takes the magenta away, moves every drawing back onto its layout and packs them. In
   the rounds in which he must not move, helmet, arms and boots come from the first drawing and only the cloak from each. As
   he sits there his cloak unfurls over his arms, too fast for four drawings. Three half steps come from these, see below.

**What the layout has, the painting has.** A cloak that hung from a bar came out as a curtain, ball joints as a jointed doll,
and rays with blunt ends as a cogwheel, whatever the words said. Mend the clay and lay out the sheet again.

He is 40 map units tall, far more than a person, for all three suns together are 1,900 units wide. The right sun is
praised in the drawings for the left one, in a mirror.

## The saddle

Only mist is painted in that valley, so nothing solid has to change when it parts. But he needs ground to stand on, and that has
to look as if it had always been there.

The first ground was a terrace of old lava, laid out by hand, painted in the tones of the hills and matched to them at its seams.
It was refused as well: from afar a slab floated in the valley. It had an outline that a finger could follow, a cliff in front, a
top as flat and bright as a table, and cracks finer than anything beside it. All of that had been looked at from close by, where
only the seams can be seen. **Judge ground in the widest view first, beside the untouched map.**

So [`saddle.py`](saddle.py) asks what the land itself would do there. The spur of the western hill and the foot of the eastern one
are drawn out over the gap until they meet in a low pass. This collage from strokes of the map is the layout, and the painter
makes one land of it. What keeps it from being an island:

- **It is a form that the two hills begin.** Its strokes run on from theirs, and its only edge is its crest, which one sees
  against the mist behind it.
- **It has less detail than the hills**, about a third of theirs in the widest view, and is as dark and as grey as they are.
- **It goes over into the land** to the front and to both sides over 30 to 40 map units, so that nobody can say where.
- **It is lit by the rule for all slopes.** `facing` finds what looks towards a sun as `DAYLIGHT` does for the hills around, and
  the light lifts its paint as it lifts theirs. The terrace had been painted three times more, with one sun each. That was a
  good light, but no other hill had it.

GPT Image is good at such a ground and shifts what it should keep. So its painting is laid back over the land by what both share
(`aligned`), gets the tones of the land (`toned`), and only the pass itself is taken from it.

The melt comes from the map as well. The cliff above the palace has glowing cracks, and `melting` lays pieces of them flat on
both slopes, as [`saddle.toml`](saddle.toml) has it. Lines drawn by hand looked like lightning, however crooked they were.

## The colossus

[`giant.py`](giant.py) builds it from the clay of the pilgrim, so both have one build and are seen from the same height:
wider shoulders, two more heads with a face, two more arms on each side, and a cloak that lies over a hill behind its back.
It was painted once as a whole, once more in the blaze of the three suns, and in sixteen drawings for its arms. The
brightness that the blaze adds became a map, so the light can run over it.

Sixteen drawings were too few for arms of that size: they leapt. Now there are 48, three between any two paintings where the
way is long. The clay tells for every spot of a painted arm where on the stone it lies, so `carried` takes each stroke along
to the pose between two paintings. Nothing is bent or blended. For cloth that only does if both paintings show nearly the
same folds, as with the half steps of the pilgrim. Any other cloth has to be painted.
