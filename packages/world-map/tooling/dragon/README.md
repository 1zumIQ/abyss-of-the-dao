# The fire of the dragon

The fire that a reader wakes in the bones of 南离火洲. What the map does with it stands in the [README of the
package](../../README.md#wonders). This makes its four pictures anew, in about two minutes:

```bash
packages/world-map/tooling/dragon/make.sh
```

It has two halves, and it was this split that made it work:

- **The flames are simulated** (`fire`): a fire in three dimensions, worked out on WebGPU in a browser. `eye.ts` and
  `ridge.ts` say what burns where. `flames.py` finds where the fire can go round, softens that seam, and lays frames,
  heat and motion on one sheet: `dragon-eye.avif` and `dragon-flames.avif`. The outlines behind which the fire of the
  eye passes were traced on the skull by hand (`socket_of_skull.py`).
- **The light on the bones is painted.** Nano Banana was shown a piece of the map and added nothing but light. It keeps
  everything in its place, so the light is what is brighter afterwards, and `light.py` takes that out:
  `dragon-glow.avif` and `dragon-embers.avif`. What is gone of the body was drawn as threads of embers on black.

## The paintings

They lie in `.daoyuan/world-map/dragon/paintings`. `light.py` cannot do without the first six, and **only the first two
can be made again.**

| Painting | What it is |
| --- | --- |
| `skull`, `ruin` | pieces of the published map, see below |
| `skull-lit`, `ruin-lit` | both once more with nothing but light added |
| `threads` | the whole body, drawn in threads of fire |
| `land` | the ground as it was before the dragon, by which `light.py` tells bone from ash |
| `design-eye`, `design-body`, `design-stages` | how the fire was to look |
| `body`, `threads-like` | the dragon while it was whole, and a piece of another take that shows what threads of fire are |

[`paintings.toml`](paintings.toml) holds the prompts. A piece and its lit twin belong together, for the light is what
differs between them. So before you have one painted over, cut it anew, as the map may have changed since:

```bash
uv run packages/world-map/tooling/ground.py 615.625 -3646.25 1084.375 -3333.75 5.12 .daoyuan/world-map/dragon/paintings/skull.png
```

```bash
uv run packages/world-map/tooling/ground.py -1250 -3950.766 1250 -2450 2.0896 .daoyuan/world-map/dragon/paintings/ruin.png
```

```bash
uv run --env-file .env packages/world-map/tooling/paint.py dragon skull-lit 4
```

How the ruin itself was painted is told in the README of the package. That was done in many small steps on the master of
the painting, which is not in Git, and its programs are not here. Of them only the plain model is, because its shape
says where the body lies (`skeleton.py`).

## What was learnt

- So large a fire needs many fine sheets of flame and has to move slowly. Thick, smooth flames look like gel. Let it
  glow only where fuel meets air (`sheet`), let what burns be patchy (`grain`), and let the whirls be 5 to 12 亿里 wide.
  Noise finer than two cells is only fuzz.
- Too much lift makes straight jets, and too little makes mushrooms. Keep the wind out of the bowl of the eye (`lee`).
- The fire goes behind the brow and comes out above it. The plate of bone that stays clear between them gives all the
  depth.
- Single flames along the spine look like tea lights. One strip that comes round again, laid along edges of bone that
  were traced by hand and rising straight up, looks like a burning ridge.
- Gold laid thinly over blue-grey ash turns olive, and red over pale bone turns pink. Begin with crimson, and let what
  glows swallow blue and green.
- A painter that is asked for light also adds flames and completes the skeleton, unless both are forbidden in so many
  words.
