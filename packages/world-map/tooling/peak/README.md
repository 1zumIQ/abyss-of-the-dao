# The late mountain spirit

From the repository root, with the [usual tools](../README.md#running-them), run

```bash
packages/world-map/tooling/peak/make.sh
pnpm exec tsx packages/world-map/testing/stage/stage.ts film peak 0 6.4 1600x900x1
pnpm exec tsx packages/world-map/testing/stage/stage.ts look peak 0 1.45 2.05 3.4 4.5 5.35 6.2 1600x900x1
```

The stage drags west, drags back, then taps at three seconds. Use `map` with `at=-540,-253,8` to study
the valley at rest. To check a fresh sheet, pass an absolute output directory to `make.sh` and compare
`peak.avif` with [the published sheet](../../src/ui/art/wonders/peak.avif).

The originals are the [tracings and brushwork](paint.ts) and three published tiles. The [measurements](../../src/ui/art/peak.ts)
start at the top left of `7-51-65`, including the overlap. Trace the saddle on the right and leave the high
cliff in place. The pale sky between the needles has to come out too, or the pine shows a white rim when
it moves east across that cliff. Cloud from `7-50-66` continues the valley behind it. Two curls from
`7-51-66` cross in front at different heights.

The uncompressed sheet is `.daoyuan/world-map/peak/peak.png`. Check the empty valley beside the lifted peak,
then the clouds, shadow and feet below them. The rear legs are cooler and sit higher in the picture.
The [walk](../../src/ui/life/peak.ts) plants diagonal pairs in turn. The rock and both trees turn together
about the foot of the slope.
