# The leg above the web

From [the tooling folder](../README.md#running-them), fetch the drawing once and make the sheet with Chromium and `avifenc`.

```bash
kit/fetch.sh web
web/make.sh
```

The tracing follows the two grey teeth and the trees just west of the river loop. The study has 1800 by 1120 pixels, two per 亿里.
From the repository root, hold the camera here during a dry interval while a distant wonder plays to see the ground in the same frame.

```bash
pnpm exec tsx packages/world-map/testing/stage/stage.ts look veins 6 1800x1120x1 at=3950,-1360,2
```

`art/web.ts` gives the stakes, the outer knots and the ground of each drawing. In `originals/web/leg.svg` the long segment turns at the knee, the foot turns back
at the ankle and the claws open last. Each part carries its own broken brush edge, so that the grain stays with the shell. The twelve drawings fit four across in
`web-leg.avif`, at three quarters of the study's scale. The shader lays the leg between two layers of mist and hides the claw tip behind the ridge.

To see the wave and the two ends of the movement with the map's camera, run this from the repository root.

```bash
pnpm exec tsx packages/world-map/testing/stage/stage.ts look web 1.4 4.2 4.8
```
