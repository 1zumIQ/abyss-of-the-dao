# The body of the Kun

The Kun itself: the skin and the fins in which it leaps, and what shows of it through the sea while it sleeps. What the
map does with them stands in the [README of the package](../../../README.md#the-kun), and how its sea is made in the
[README of the folder above](../README.md). This makes both pictures anew, in a few seconds:

```bash
kun/body/make.sh
```

| Step | From | To |
| --- | --- | --- |
| `sheets.py skin` | `side`, `crown`, `fins` | `kun.avif`: the skin of the trunk, unrolled, and below it the flukes, the pectoral fin and the crest |
| `sheets.py deep` | `whole` | `kun-deep.avif`: its shadow in red, and the glints on that in green |

These are only its paint. `render/shaders/kun.ts` lays it round a spine of joints, turns the fins at their roots and
gives all of it its light. `KUN_SHEET` in `art/kun.ts` says for both where the four parts lie on the sheet. **What the
shader has to know besides are the eyes, which it lets glow**: that of the `side` comes to lie at 342, 280 on the sheet,
and that of the `whole` is at 344, 481 of the painting, or at 0.277 and 0.492 of the ground of its shadow.

The barbels and the long rays at the tips of the flukes have no paint. The shader draws them.

The upper left corner of the `whole` lies at 1800, 4560 on the map, and each of its pixels is 1.2 亿里 wide there. The
line around the Kun in `art/kun.ts` was traced on it.

## The originals

`kit/fetch.sh kun/body` fetches them, and **none of them can be made again**.

| Original | What it is |
| --- | --- |
| `whole` | the Kun as one looks down on it in the sea |
| `side` | its trunk and its head from the left: straight, without any fin, and cut off where the flukes begin |
| `crown` | its head and the front of its back, from straight above |
| `fins` | the pectoral fin, the flukes and the crest, apart from each other |

GPT Image painted them on a transparent ground, the `whole` first and the others after it. Its grain does no harm here,
for the Kun lies over the map and not in it, and `cleaned` takes it out. [`paintings.toml`](paintings.toml) holds the
prompts. The outline of each was drawn by hand before, and the painter was shown that. These drawings are in `guides`.

## What was learnt

- **At rest nobody may see a fish.** At first the `whole` lay under the water, plain to see, and after a press it
  wriggled in its place. So there was nothing to find, and what moved was a picture. Now the deep holds a blurred shadow
  and fine glints, of which the shader lets only a few through at a time. Under the pointer an eye opens, and not before
  the leap there is a body.
- What moves by itself is painted by itself, and nothing else with it. The prompt of the `side` forbids every fin by its
  name.
- **One view does not do for a body that rolls.** From the side one sees the back only edge-on, so its scales were drawn
  out as it turned over. That is why the crown has a painting of its own. Behind it, where there is only the side view,
  the shader keeps a little below the ridge.
- On the sheet the skin lies by the angle round the body and not by the height in the painting. So a step down the sheet
  is as much skin at the back as on the flank.
- The painter leaves a soft rim around everything, and stray colours where nothing covers: grey, white, bright blue.
  Take the paint from a few pixels within the outline and lay dark water under the rest before anything is blurred, or a
  light line runs along every edge.
- **When the leap looked poor it was the light and not the paint.** The skin came out of the sea dry. The film of water
  on it, the beads and the gleam of its scales are the work of the shader.
