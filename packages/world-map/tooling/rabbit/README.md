# The medicine rabbit at 广寒宫

From the repository root, with the workspace's Chromium and `avifenc`, run

```bash
packages/world-map/tooling/rabbit/make.sh
pnpm exec tsx packages/world-map/testing/stage/stage.ts film rabbit -3.65 12.35 740x620x1
```

The drawings are the originals. [Fur](fur.ts) and [jade](jade.ts) hold the brush paths. [Ink](ink.ts) places
the two paws along the pestle, turns the face towards the reader and folds the ears away from the falling rim.
The three snow caps that cut into each drawing follow the rail at `at=74.43,3108.45,17.4`. The tiles stay intact.
The [sheet layout and sprigs](../../src/ui/art/rabbit.ts) register the drawings and the starts of the flowers on the map.

The first nine rows hold the rabbit, the last row the turns of a falling blossom. Each pose is drawn at four times
the working size, then softened into the light of the bridge. The [motion](../../src/ui/life/rabbit.ts) blends
neighbouring drawings on a slow lift and shows individual ones on the quick turns of the pestle and mortar.

The sheet before packing is in `.daoyuan/world-map/rabbit/sheet.png`. An optional output folder after `make.sh`
receives `rabbit.avif` for comparison. The [stage](../../testing/stage/stage.ts) writes `.daoyuan/world-map/stage/rabbit.mp4`.
It presses once at zero, moves away, then taps three times starting at 4.4 seconds.
