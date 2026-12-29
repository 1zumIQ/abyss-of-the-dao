# Working views of the hidden scenes

Use these when changing a drawing, a tracing or a sequence. [The camera notes](views.toml) keep the regional
views from the five volumes, the views used for tracing and selected moments on the [stage](../../testing/stage/stage.ts).
They are editing references. The map still owns the motion, the sheet layouts and the camera paths.

Run from [the tooling folder](../README.md#running-them). The results go to
`.daoyuan/world-map/studies/<scene>`. The stage uses its usual scratch folder, so run one command at a time.

```bash
kit/fetch.sh shed
uv run studies/make.py before shed
studies/details.sh shed
uv run studies/make.py near shed
uv run studies/make.py look shed
uv run studies/make.py film shed
```

- **before** puts each saved view on the left and the current map on the right at the same size and scale.
  The left side comes from `originals/<scene>/before` in Git LFS. Fetch that folder first. The right side uses
  the published art in the working tree, so rebuild changed sheets there before comparing. Watch the registration
  of the stone, not the exact shape of the mist.
- **near** takes a 1134 by 756 view of the surrounding land. The fourth number is the stage time for that shot.
- **look** takes the listed frames in one run, so an earlier gesture can affect a later frame.
- **film** records from the first listed moment to the last at 60 fps. This needs ffmpeg with libx264.
  The stage supplies the gestures. For example, fishing shows the seven catches and the lake begins with eight moons.
  The footprints camera follows the steps west over the water and, on a portrait stage, comes back to frame the whole trail.

The last three commands work for every scene in the table. Pass several names to see them in succession.
`before` works for the names in the middle column. The filenames there omit `.webp`.

| Volume | Scene and earlier views | Other scenes |
| --- | --- | --- |
| I | `market` hollow, canopy, forest · `alchemy` terrace, valley · `monk` gate | `web`, `practice`, `ghosts`, `footprints`, `moons` |
| II | `rabbit` gallery · `wedding` bridge · `shed` bank, pool · `fox` spring, lake · `peaches` eaves | `dunes`, `tenth`, `sunset` |
| III | `falling-isle` gate · `cranes` bridge · `bargain` roof · `fishing` willow · `bottle` island, steps, ledge | `hundred`, `woodcutter`, `falls` |
| IV | `feather` palace, stairs, close · `skiff` ridge · `caravan` road · `peak` pines · `ape` ore · `tails` grove · `ferry` landing · `desk` wall, shore · `chest` ribs | |
| V | `explosion` ridge, valley · `ginseng` bank · `gourd` slope · `suns` valley · `duel` blade, canyon · `link` wall | |

The bottle's ledge already shows the first cottage. Keep that frame for joining the second painting to it.
The older market, alchemy and gate studies predate the unpressed stage. The comparisons use the same framing at rest.

## Drawing details

[The ImageMagick cuts](details.sh) are the enlargements used at the drawing table. A changed tile or cutout
sheet may move a detail. Check the crop against its new source before retracing.

| Run after `studies/details.sh` | What to check |
| --- | --- |
| `tenth hundred bargain` | The two roofs of 万宝楼, the join across the two tiles of 星辰塔 and the shop fronts |
| `falling-isle falls` | The edges of the paving and cliff, the spire, the fork of the cascade and the foreground in front of the water |
| `shed cranes` | The two hems of the skin, the water mask and the rail below the flight. Fetch both sets of earlier views first |
| `bottle` | The window lattice on both paintings. Fetch the bottle originals first |
| `skiff caravan` | The ridge, the boat studies from 建康 and the camel strides from the buried city. Fetch the skiff's earlier view first |

For the cut lines of the [fox](../fox/README.md) and the painting guides of the [glacier](../sunset/README.md#guides),
use the programs with those drawings. None of these studies calls a painter or writes to the originals.
