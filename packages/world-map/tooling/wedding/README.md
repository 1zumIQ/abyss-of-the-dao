# A wedding at the bridge outside Luoyang

From the repository root, with the [usual tools](../README.md#running-them), run

```bash
packages/world-map/tooling/wedding/make.sh
pnpm exec tsx packages/world-map/testing/stage/stage.ts film wedding 0 30 768x432x1 at=-78,-288,17.4
```

The stage lifts the curtain five seconds into the walk. For just the meeting, the lifted corner and the turn on
the arch, use `look wedding 5.9 9.5 18` with the same view. The film and stills go to `.daoyuan/world-map/stage`.

[The line drawings](draw.ts) are the originals. The only borrowed paint is the door and its light from the next gate
on the same wall, in tile `7-56-65`. The double eaves, posts and parapet were traced on the 720 by 416 view
at `-78,-288,16`, as was [the way underfoot](../../src/ui/art/wedding.ts). If the bridge is repainted, check both tracings
against that view. The foreground covers the travellers where the old stone should show through.

Each row is one stride or gesture. The rear of the chair and the roof turn together, leaving the side curtain free
to open even on the stairs. Each pole takes its slope from the two shoulders that carry it. The last rows hold
the loose pieces and the foreground mask. The sheet is drawn at triple size in Chromium and reduced before packing.
To compare a fresh copy, give `make.sh` an absolute output directory and compare its `wedding.avif` with
`src/ui/art/wonders/wedding.avif` in this package.
