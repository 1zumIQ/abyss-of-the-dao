# A feather in the weak water at 玄冥仙域

From the repository root, with the [originals](../README.md#originals) present, run the following.
An optional absolute output folder after `make.sh` keeps a trial separate from the map. No painter is called.

```bash
packages/world-map/tooling/feather/make.sh
pnpm exec tsx packages/world-map/testing/stage/stage.ts look map 0 1200x810x1 at=811,10784,8.7
pnpm exec tsx packages/world-map/testing/stage/stage.ts look feather 1.58 3.2 5 6.95 8.4 9.53 10.8 11.4 12.9 1440x900x1
pnpm exec tsx packages/world-map/testing/stage/stage.ts film feather 0 14.5 1440x900x1
```

The stage shows the close views. For the approach and return, choose 玄冥仙域 on the full map and tap the
feather on the first bend below the steps to the right of the twin arches.

## The bend

The [guides](../README.md#originals) (`originals/feather/before`) are three frames of the map. `palace` at `800,10860,3.8` gave the
colours of the flames and the eaves. `stairs` is the first view above. `close` at `815.5,10781,56` gave
the shape of the two banks in 1536 by 1024 pixels. The [tracing](../../src/ui/art/feather.ts) puts the
eddy at (822, 422) on that last view. The [prompts](paintings.toml) name the guides in order.

The [shader](../../src/ui/render/shaders/feather.ts) draws the feather from its shaft out to the partings
of the barbs. That needs no picture. A lingering pointer or a press brings the three AVIFs. The pale blue of
`bend` tells the shader where water can deepen. A softer reading of the same blue keeps a rim of shallow
water beside the rocks. The tree on the right still stands in front of the robe. The tiles stay intact.

## The catch

Read `abyss` from top to bottom. The prow, the blade and the stairs pass at different depths behind
the quill. The [course](../../src/ui/life/feather.ts) brings the seated figure into view ahead of the stairs.
The [packer](paint.ts) leaves the wrist on the portrait and puts 64 [hand drawings](hand.ts) below it.
The index finger and the heel of the shaft follow the same joints until the other fingers curl over them.
Check the contact as the thumb comes across. The feather should disappear behind the fingers before
the clear water comes back.
