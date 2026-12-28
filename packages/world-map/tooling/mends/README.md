# The first repairs of the map

The [painting](../map/README.md) holds the result of the repairs. Here are the places that were cut out, the hand
drawings and the takes, including the ones that were turned down. Nothing here writes into the painting or asks a
painter for another take. Run the commands from `packages/world-map/tooling`.

## One window

The old names belong to the drawings. Find a place by its coordinates or the words in [traces](traces), or start with
the bell tower, the roof over the pier and the corner tower at (62, -272).

```bash
kit/fetch.sh mends/y-bell
uv run mends/windows.py y-bell
uv run mends/tracing.py y-bell
```

`kit/fetch.sh mends/<name>` fetches just that window. In a checkout that already has the LFS objects locally,
`git lfs checkout 'packages/world-map/tooling/originals/mends/y-bell/**'` from the repository root is enough.
The whole set under `originals/mends` is about 4 GB and is separate from the ordinary map build.

| In `.daoyuan/world-map/mends/windows` | What to look at |
| --- | --- |
| `-old.png` | The ground when the window was cut, on the pixels of level 7 |
| `-ref.png`, `-in.png`, `-mask.png` | The reference, the hole and the mask. Transparent pixels of the mask admit paint |
| `-sk.png`, `-like.png` | Construction lines or a clay model, and, where there was one, a finished counterpart |
| `-t1.png`, `-s1.png`, … | Takes over the hole (`t`) or the drawing (`s`), with their working text alongside |
| `-t1-old.npy`, `-t1-new.npy`, … | The window before and after fitting that take. Several windows were fitted again on slightly different ground |
| `-g1-old.npy`, `-g1-new.npy`, … | A geometric correction, usually a row of piers straightened under one beam |

The pictures keep their pixels. The 330 painter PNGs with a resolution header recorded 2834 pixels per metre on each
axis. The restored files use the PNG encoder's defaults for compression and metadata. The pairs keep the original
16-bit values in blue, green, red order. In each `window.npz`, `before` is the shared base. A `before_<take>` replaces
it for that take alone. Adding `change_<take>` in unsigned 16-bit arithmetic gives the fitted result. The cut and
sketch use the same idea in bytes, over the reference and the cut respectively. `studies.npz` keeps the first eight
fitted pictures and the special sources of the castle, the petal and the star lines at their own precision.

To restore every window, fetch `mends` and run `uv run mends/windows.py --all`. This expands 331 takes, their guides
and 348 pairs into about 11 GB. For the order in which the work went into the painting see [repairs.toml](repairs.toml).
The list has 296 entries. It includes the second placement of `c-yt-s2` and twelve hand repairs. This set did not contain the
untouched world or a separate input to every hand repair. The list records the work, while the sheets below recover
its result.

## Changing the drawing

In each tracing `at` is the centre in map units and `px` the side in pixels at level 7. `mask` marks what the painter
could touch. `lay`, `core` and `band` governed which of that came back. `sketch` contains construction lines. The
faces and strokes of a `clay` model run from back to front. `shear` gives the tops or feet that stay put and the lean
that comes out. A revised placement in `laid` can differ from the drawing the painter saw.

- [tracing.py](tracing.py) draws the masks and transparent working layers, or straightens a row over its recorded
  ground. For example, try `uv run mends/tracing.py a-lco2 y-bell b-lot1`. The drawings go to `mends/tracing` under
  `.daoyuan/world-map`. The saved cuts in `windows` stay as they were.
- [touches.toml](touches.toml) holds the hand placements. `uv run mends/touches.py m-moon-right y-gallery` shows the
  join in the moon's rim and the lift of the roof. Without names it tries all twelve. These comparisons use the
  **current** ground, which already has the repairs. They need the map sheets and, for the castle and crystal, the
  `mends/castle` and `mends/touches` originals. To try an earlier window pass it to `retouch` in [touches.py](touches.py).
- For another repair on the map, move the chosen outlines into [map/mends.toml](../map/mends.toml) and follow
  [Mending a spot](../map/README.md#mending-a-spot). Convert `px` to `side` by dividing by the level's pixels per
  map unit. Check the fit on today's land before painting. The old masked instructions and the old guides belong
  together. In particular `jing-t3` was shifted from an earlier cut and has its own text.

## The painting on either side of the dragon

```bash
kit/fetch.sh map/painting
kit/fetch.sh mends/levels
uv run mends/levels.py before
uv run mends/levels.py ruin
```

The first command in Python restores the five levels before the dragon, in `.daoyuan/world-map/mends/r3` to `r7`.
The second restores the five levels with it, in `w3` to `w7`. Each set takes about 8 GB. The third level holds the
whole painting and the old open-sea field. Each finer block has colours `c` and a Boolean coverage mask `h`.

[levels.toml](levels.toml) lists the columns and, after each column, its rows of blocks. The two versions share the
unchanged sheets with the map. Thirty earlier sheets and the original sea field cover the differences. When studying
these versions later, use the painting and the list **from the same revision**. Editing a shared sheet changes what is
read there. For the present ruin and the fire see [the dragon studies](../dragon/studies/README.md).

The [plans](../originals/mends/plans) record the earlier world layout, the selection of views, the motion layers,
the cameras and 181 requests for the first painting, grouped by batch. Paths there are relative to that earlier
studio. Many of its individual input and output images had already gone. The plans are historical references.
