# The monk at the gate

From `packages/world-map/tooling`, with the [usual tools](../README.md#running-them) and `dwebp` from libwebp, run

```bash
kit/fetch.sh monk
monk/make.sh
```

Give `make.sh` a folder to put both files there instead. To see them in the map, run

```bash
pnpm exec tsx ../testing/stage/stage.ts look monk 1.9 3.1 6.5 11.2
```

## The paving

The close painting in `originals/monk/gate.webp` follows [this guide](../README.md#originals) (`originals/monk/before/gate.webp`) and
[prompt](paintings.toml). The guide covered 1370 by 900 pixels at `at=-1855,-407,17.4`. The stair, the kerbs and the trunks agree
with the old view to within a few pixels after scaling the painting to those bounds. Its edges fade back into that view.
It goes under the light of the map, so the lamp at the landing still burns. The tiles stay as they were.

Run [the registration](register.ts) against the guide before replacing a painting. It reports the centre and size in
map units found by fitting five regions independently. If the estimates disagree, check which landmark moved before
changing [the gate bounds](../../src/ui/art/monk.ts). Pass a new painting as the last argument to try it in place of
the accepted one. The command writes nothing.

```bash
pnpm exec tsx monk/register.ts
```

## The drawings

`ink.ts` draws each pose at four times its final size. The two hands take their places along the bamboo pole.
The sleeves hang from them, the shoulders shift over the hips and the feet stay fixed on one stone. The shadow of the straw
follows its tip. The colours come from the lit ochre at the left of the stair and the cooler shade beneath the trees.

`MONK_SHEET` gives the cell size, registration point at the sandals and last frame of each movement. The first movement
plays both ways while he works. Raising his head, looking west as the broom goes by and bowing again lead back to the first drawing.
The leaves and the sand move independently of the drawings. The original map gives the two kerbs their slope and the dune crests
their positions in `art/monk.ts`.
