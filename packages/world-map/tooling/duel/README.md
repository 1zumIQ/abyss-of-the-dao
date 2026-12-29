# Blades against gold

Below 庚金剑冢 a great blade leans against the cliff west of the sword heap. A press on it turns the far end of the canyon
red, and two armouries fight over the heap. The [choreography](../../src/ui/life/duel.ts) holds every time and every
flight. The [painter](../../src/ui/render/duel.ts) and its [shaders](../../src/ui/render/shaders/duel.ts) work each
picture out from the seconds since the press. Nothing of it is filmed, and nothing is loaded before somebody lingers over
the blade or presses it.

## Rebuilding

From the repository root, with the [usual tools](../README.md#running-them), fetch the originals once if needed.
Rebuilding uses only local pictures.

```bash
packages/world-map/tooling/kit/fetch.sh duel
packages/world-map/tooling/duel/make.sh
pnpm exec tsx packages/world-map/testing/stage/stage.ts look duel 2.6 4.36 8.7 9.2 13.75 1440x900x2
```

| File in `src/ui/art/wonders` | Contents | Program |
| --- | --- | --- |
| `duel-dusk.avif` | Red is what stands before the light, green how much an edge catches of it, blue how far the dusk goes. | [`dusk.py`](dusk.py) |
| `duel-shafts.avif` | How the light spreads in the dusty air past the blades of the heap. | [`dusk.py`](dusk.py) |
| `duel-clouds.avif`, `duel-strokes.avif` | The burning clouds behind the heap, and eight strokes of a dry brush. | [`sky.py`](sky.py) |
| `duel-arms.avif`, `duel-relief.avif` | Fifteen weapons, each lying on its side, and how far each stands out from its middle. | [`sheet.py`](sheet.py) |
| `duel-bare.avif` | The ground under the eight swords that fly. | [`bare.py`](bare.py) |
| `duel-dust.avif` | Four bursts, four jets of sand and four pieces of a rolling front. | [`dust.py`](dust.py) |

`make.sh` takes another folder as its argument, to look at them there. How large each sheet is and where everything lies
on it stands in [`src/ui/art/duel.ts`](../../src/ui/art/duel.ts), which the programs read through `kit/facts.ts`.

## The dusk

The dusk is no tint. The map's own paint is lit from behind, so three maps have to know the canyon.
[`traced.toml`](traced.toml) outlines the gorge within two units, and `dusk.py` snaps that to the edges of the paint. Three
things there are drawn by hand because the painting hides them in mist: the ledges in which both cliffs end, the light that
hangs in the mist at the foot of the western one, and the thin blades that stand before that.

- A straight edge between the light and the rock looks like a window. `ragged` breaks it into ledges.
- Light from behind rims the crest of the heap and is lost close behind it. Laid over the swords it was a stripe.
- Day mist between the blades stays blue under any red, and the heap looks cut out. Down its right slope the mist is lighter
  than any steel, so `misty` tells the two apart by that and lets the mist burn with the sky.
- The gears are drawn by the shader, because they have to mesh. Whatever stands above the cliffs sinks into painted smoke.
  Two round holes over one opening make a face, so there is a hole under every tooth.
- They rise from behind the heap once the sky burns and are gone before it cools. Faded in, they were a slide projection.
- No red of the sky is as saturated as `kit/flashes.py` counts it. A little purer, and every tooth that passed made it flash.

## The weapons

`arms.py` lifts the eight swords off the published map, turns each onto its side and lets its hidden end run out in a
point. `forge.py` builds the seven golden weapons from the outlines in [`forged.toml`](forged.toml). Both give every
weapon a relief, which the shader turns in space.

A blade that lay in the ground is smeared once it is enlarged, and a gilded outline has no hand in it. So Nano Banana
painted both sheets once more over what [`guides.py`](guides.py) lays out for it. On the map each sword keeps the broad
tones that it has there, or one would see it change as it stirs. What is chased into the gold is only painted. The relief
under it stays smooth, or a weapon seen from its edge would be ragged.

No weapon is stretched as it flies, for the hilt is the first to go. Its speed shows in the trail, which begins behind the
shaft and is narrower than the weapon.

Traces, places and lengths are measured in 亿里 from the top of the heap at (-1549, 37).

## Dust, clouds and strokes

All three came white on black, so that the map can colour them by the light around them. Dust worked out from noise looked
like wool. Painted dust was right at once, but only in a few large masses: a hundred small ones read as leaves. The last
blow therefore wraps the painted front once around a ring that widens.

The strokes begin loaded and run dry. A trail lays its stroke with the full end at the weapon, and a ripple in a golden
ring is one stroke that goes once around. A trail that only grew paler looked like a pane of glass by day, so it stays as
thick as paint and tears into its hairs.

## Painting

[The prompts](paintings.toml) also hold five designs by GPT Image, drawn over a crop of the map for composition and
light. Nothing on the map is made from those. Before another take of the weapons or the field, lay out what the painter is
shown. This calls no painter.

```bash
cd packages/world-map/tooling && uv run python -m duel.guides
```

| Original | Chosen for |
| --- | --- |
| `gold.avif`, `steel.avif` | outlines that stay on the guide, and steel without a golden tone |
| `field.avif` | the ground without the eight swords, stroke for stroke the map elsewhere |
| `dust.avif` | feet that are lost in the ground, and long tongues in the jets |
| `clouds.avif` | the rift that rises to the right, along which the two great weapons meet |
| `strokes.avif` | eight bands of the same height |
| `before/canyon.webp`, `before/hilts.webp` | the crops of the map that the painters were shown |
