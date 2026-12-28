# The fire of the dragon

The fire that a reader wakes in the bones of 南离火洲. What the map does with it stands in the [README of the
package](../../README.md#the-dragon-of-南离火洲), and how the bones themselves were painted into the land in
[`ruin`](ruin/README.md). This makes the four pictures of the fire anew, in about a minute:

```bash
dragon/make.sh
```

It has two halves, and it was this split that made it work:

- **The flames are simulated** (`fire`): a fire in three dimensions, worked out on WebGPU in a browser. `eye.ts` and
  `ridge.ts` say what burns where. `flames.py` finds where the fire can go round, softens that seam, and lays frames,
  heat and motion on one sheet: `dragon-eye.avif` and `dragon-flames.avif`. The outlines behind which the fire of the
  eye passes were traced on the skull by hand (`socket_of_skull.py`).
- **The light on the bones is painted.** Nano Banana was shown a piece of the map and added nothing but light. It keeps
  everything in its place, so the light is what is brighter afterwards, and `light.py` takes that out:
  `dragon-glow.avif` and `dragon-embers.avif`. What is gone of the body was drawn as threads of embers on black.

## The originals

`kit/fetch.sh dragon` fetches them. `light.py` cannot do without the first six, and **none of them can be made again as
they are**.

| Original | What it is |
| --- | --- |
| `skull`, `ruin` | pieces of the published map as the painter was shown them, see below |
| `skull-lit`, `ruin-lit` | both once more with nothing but light added |
| `threads` | the whole body, drawn in threads of fire |
| `land` | the ground as it was before the dragon. By it `light.py` tells bone from ash, and the ruin begins with it |
| `design-eye`, `design-body`, `design-stages` | how the fire was to look |
| `body`, `threads-like` | the dragon while it was whole, and a piece of another take that shows what threads of fire are |

[`paintings.toml`](paintings.toml) holds the prompts for the light. The [earlier studies](studies/README.md) recover the
whole `body` from its model, two painted windows and their instructions. A piece and its lit twin belong together,
for the light is what differs between them. Before you have one painted over, cut it anew, as the map may have
changed since. The skull lies where `socket_of_skull.py` says:

```bash
uv run kit/chart.py 615.625 -3646.25 1084.375 -3333.75 5.12 originals/dragon/skull.webp
```

```bash
uv run kit/chart.py -1250 -3950.766 1250 -2450 2.0896 originals/dragon/ruin.webp
```

```bash
uv run --env-file ../../../.env kit/paint.py dragon skull-lit 4
```

## What the map has of it

`skeleton.py` has the bones of the whole dragon as geometry. Its shape says where to look for bone and for threads, and
along its spine the fire runs through the embers. The `spine` of `DRAGON` in `art/dragon.ts` is the same line with fewer
joints, along which the map lets the flames catch.

**Two grounds in the map's code follow from what is made here**, and nothing carries them over by itself. `DRAGON.glow`
in `art/dragon.ts`, which the light on the skull covers, changes with every take of `skull-lit`. And `DRAGON.fire`,
which shows the fire of the eye, follows from `view` and `socket` in `fire/eye.ts`. On another ground the fire would lie
stretched or beside the skull. So `light.py` and `flames.py` compare them, and stop with what has to be written there.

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
