# The sea of the Kun

The water of the leap and of the dive is a simulation. It is worked out here, painted, and packed into the films that
the map plays around the living Kun. What the map does with them stands in the [README of the
package](../../README.md#wonders). This makes both films anew, in a quarter of an hour for each on an M-series Mac:

```bash
packages/world-map/tooling/kun/make.sh
```

`make.sh dive` makes only the one. **It is needed after every change to the leap in `life/kun.ts` or to `WATERS` in
`art/wonders.ts`**, or the water no longer fits the body. No two bakes are alike to the drop, but they show the same
sea.

| Step | From | To |
| --- | --- | --- |
| `poses.ts` | the poses in `life/kun.ts`, the films in `art/wonders.ts` | `leap.json`, `poses.f32` |
| `fins.py` | the fins and flukes of `kun.avif` | `fins.json` |
| `coast.py` | `sea.webp` and the tiles | `land.f32`, `coast.f32`, `ice.f32` |
| `simulation` | all of these, `common.json` and the settings of the film | `pictures`, `drops.f32` |
| `drops.py` | the drops that were recorded | `drops.i16` |
| `films.py` | the pictures and the drops | `kun-breach` and `kun-dive`, each as `.webm` and `.mkv` |

## Changing how it looks

A bake takes long and a picture does not. So keep the moments that matter, and then paint these again and again:

```bash
.daoyuan/world-map/kun/sea keep breach 1.9 2.6 3.4 4.4
```

```bash
.daoyuan/world-map/kun/sea paint breach 2.6 4.4 '{"look": {"mist": 0.1}}'
```

On kept moments `look`, `surface`, `burst`, `ring` and `hides` can be changed, and everything else only by working the
sea out anew. What each number means stands in `simulation/Settings.swift`. The program is there once `make.sh` has run.
For the last word look at the films in the map with `testing/stage`.

## How it is worked out

- 96 million particles in a tank of 384 x 320 x 312 cells, each 8 亿里 wide (FLIP on a staggered grid). The pressure is
  solved by conjugate gradients with a multigrid. The shaders are in `simulation/shaders`, in the order of a step:
  `tank`, `liquid`, `pressure`, `spray`.
- The Kun in it consists of balls along the very poses that the map draws. The map looks at the water from the south
  under one angle and without perspective, so the simulated Kun covers the drawn one to the pixel.
- Every particle remembers where it was a moment ago and carries how much air was beaten into it. So foam is a lace that
  the flow itself has stretched.
- `matter` lays out what the painter needs, and `picture` marches along each line of sight: the surface, the water
  behind it, torn water as a veil of threads. It gives two pictures, one of what lies before the Kun and one of what
  lies behind it.

## What was learnt

- The [designs](paintings.toml) by GPT set the goal: a skirt of torn foam, a crown that is closed all around, a twisted
  column. Compare with them at full size and side by side, and look at the water without one of its parts, such as
  `{"look": {"mist": 0, "veilDensity": 0}}`. That showed at once what tuning had not.
- Low water is only what it changes about the calm sea, and that dies away in a ring around the Kun. Otherwise the walls
  of the tank show as straight lines. The map paints the calm sea itself, with clouds from afar and without from close
  by.
- The light comes from the upper left. The whites are bright, the hollows deep, and mist and veil nearly off. Each of
  these alone looked good, and all together they made everything grey.
- A few particles in a lump are drawn as a swarm of drops, or they look like blurred balls. Closed bubbles, films of
  water on the endless cliff of the land, and inlets smaller than the grid are left out.
- A push from below makes a boulder of water. The crown needs only the body and a short push outwards. The column after
  the dive comes by itself, but has to be made to fall in time (`falls`).
- A codec loses colour first, and foam turns to cream. So colours are kept relative to that of foam and twice as gaudy.
  Weaker than in `films.py` the lace turns to mush, and stronger nobody sees a difference, because the map sharpens a
  film and lays its own threads of foam over it.
- The numbers of a film are not light. A film that calls its colours bt709 is bent by browsers on the way. Named sRGB,
  all of them give the same.
