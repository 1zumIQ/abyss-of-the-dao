# Before the dragon became a ruin

These are the first studies of the dragon of 南离火洲, including its model, whole body and first fire. The
[ruin](../ruin/README.md) still paints the land, and the [fire](../README.md) has since been made anew. Run from
`packages/world-map/tooling`.

Their own originals, 0.6 GB, are [not in the repository](../../README.md#originals). On the machine that has them, link
them in first:

```bash
ln -s <where it is kept>/dragon/studies originals/dragon/studies
kit/fetch.sh dragon
kit/fetch.sh map
dragon/studies/make.sh
```

With all of them present only the last command is needed. It uses no painter. The output goes to
`.daoyuan/world-map/dragon/studies` and `.daoyuan/world-map/dragon/ruin`. The four previews in `studies/levels` leave
the sheets of the map untouched. The studies do not run in the ordinary art build.

| Step | What it gives back |
| --- | --- |
| [model.py](model.py) | The coloured model over the ground, from the bones in [skeleton.py](../skeleton.py) |
| [body.py](body.py) | The fitted body, the two guides for its new tail, the first join, the colour correction and the views for the design and the fire |
| [erosion.py](erosion.py) | The gaps in the tail, ribs, neck and antlers where the land shows through |
| [The ruin](../ruin/README.md) | The buried bones and five finished windows, the foreleg, the broken tail and the four levels of the painting |
| [The early windows](../ruin/studies.py) | The first close trials, the rough and smooth designs, the worn bone sample, the hand mask and the tail before rounding |
| [awakening.py](awakening.py) | The older heat map and strip of light, `fire.avif` and `soul.avif`, from the ruin as it was **before** the last tail went on |

## The originals

[paintings.toml](paintings.toml) and the [ruin's instructions](../ruin/paintings.toml) record the painters' words and
guides. The same instructions sometimes gave several takes. The variants in
`originals/dragon/studies/variants` include the earlier skull, rejected windows, other tails and other fires. A change to a guide needs a fresh take in
every window that depends on it. The existing originals stay available for rebuilding without another take.

- `land` was the first concept view. `ground` is the underpainting of the model. Its colours were rounded down,
  whereas `../land` was rounded to the nearest byte. Interchanging these two changes millions of background samples.
- `coil`, `crater`, `sweep` and `awake` are the four compositions. The last showed the painter of `bones` the manner
  of the fire. The reference for `tail` was cut from that first fit **before** it was put down in sixteen bits.
- `bones.npy`, `joined.npy` and `clean.npy` keep the three fits in sixteen bits. `design-before.webp` is the guide
  kept as `../ruin/design-guide`. The larger `body.webp` kept in the parent folder came from a reduction to
  4096 by 2459 with the last three rows taken off. The two cuts serve different painters.
- `ribs` gave the worn bone in `../ruin/material`. `placement` shows where the first five windows lay on the stage.
  The first rough windows were cut before rounding. The smooth ones were cut after it.
- `wake` shows the light, `fire` was the reference for the long spirit, and `soul` was the take from which the strip
  was cut. The first heat sheet holds heat in red, delay along the spine in green and freedom of the flames in blue.
