# The frozen sunset

At the head of the inlet north of the footprints, the upper lip of the glacier overhangs a wall of clear ice.
The [painting](../../src/ui/art/sunset.ts) places it on the map. The [course](../../src/ui/life/sunset.ts) takes
the camera in for the last sliver of sun. The [shader](../../src/ui/render/shaders/sunset.ts) draws the light at
every moment, including what reaches the water. The tiles stay intact.

## Rebuilding

From the repository root, with the [usual tools](../README.md#running-them), fetch the originals once if needed.
Rebuilding uses only local pictures.

```bash
packages/world-map/tooling/kit/fetch.sh sunset
packages/world-map/tooling/sunset/make.sh
pnpm exec tsx packages/world-map/testing/stage/stage.ts look map 0 1440x900x1 at=-1614,3063,1.76
pnpm exec tsx packages/world-map/testing/stage/stage.ts look sunset 1.6 3.3 6.5 8.7 1440x900x1
```

The two lossless [originals](../originals/sunset) show cold ice, with no sun. In `ice.webp` the outer ridges and
the two spurs at the waterline register with the tiles. `glass.webp` resolves the face alone. The four edges of
that study fall away inside the first. [The packer](sheets.py) takes the colour of the surrounding snow from
the tiles and keeps the deep blue inside the cliff. It makes three files in `src/ui/art/wonders` or in a folder
passed to `make.sh`.

| File | Contents |
| --- | --- |
| `sunset-ice.avif` | The small inset seen on the approach. |
| `sunset-close.avif` | The same inset at the full scale of the study. Both have soft edges and go under the weather. |
| `sunset-light.avif` | Red transmits the disc. Green picks out the silver edges that refract its light. Blue above halfway marks snow, below halfway open water. |

[The traces](traced.toml) are in pixels of the first study. Follow the long oblique shelf through the glass, then
the sharp needles on the shelf in front of it. The first takes some light out of the disc. The second hides it
entirely. The last arc is part of the same disc, so it disappears between the needles. For snow, the traces only
choose which side of the ridge faces the sun. The brushwork inside them gives each stroke its share of gold.

## Guides

[The prompts](paintings.toml) describe both studies. To recover the guides from the unchanged tiles and the
accepted first study, run the following from the repository root. These commands call no image model.

```bash
uv run --directory packages/world-map/tooling kit/chart.py -1826 2962 -1442 3218 4 ../../../.daoyuan/world-map/sunset/bay.webp
uv run --directory packages/world-map/tooling kit/chart.py -2010 2650 -810 3450 1.28 ../../../.daoyuan/world-map/sunset/ridges.webp
magick packages/world-map/tooling/originals/sunset/ice.webp -crop 600x400+474+336 +repage -resize 1536x1024 -define webp:lossless=true .daoyuan/world-map/sunset/glass.webp
```
