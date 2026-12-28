# The unfinished map beyond the wall

With the [originals](../README.md#originals) present, run these from the repository root.
The first command rebuilds both AVIFs from local files. An absolute output directory as its first
argument keeps the results separate. Intermediate sheets go to `.daoyuan/world-map/desk`.

```bash
packages/world-map/tooling/desk/make.sh
pnpm exec tsx packages/world-map/testing/stage/stage.ts film map 0 7 1440x900x1 at=5850,-2700,0.52
pnpm exec tsx packages/world-map/testing/stage/stage.ts film desk 0 16.6 1440x900x1
```

The first film holds the cape and desk in one view. The second follows the brush from a press.
On the interactive map, tap the nib near (6513, −3087). The two [reference views](../README.md#originals) (`originals/desk/before`)
were taken at `5880,-2750,0.465` and `4542,-2176,1.32`. The [prompts](paintings.toml) are for another
take of the bare table or the island. Repacking needs only the accepted paintings, the map tile,
the workspace tools and `avifenc`.

## Two sheets

- [The table](paint.ts) shares its sheet with the brush, the rollers, a red cord and the pine. The
  miniature uses the [mortal world](../../src/ui/art/tiles/0-0-0.avif) inside its tile overlap. The
  [projection](../../src/ui/art/desk.ts) carries the island through that same square onto the silk.
  The [painter](../../src/ui/render/shaders/desk.ts) shades the rock with the map's passing clouds.
- [The hand](hand.ts) starts with the time the brush reaches each part of the outline, the ink and
  its wet edge. The remaining cells show the wrist lifting, the fingers closing and the sleeve
  gathering on the way down. Adjust the flat contour in the projection and the other poses in the
  drawing. The [motion](../../src/ui/life/desk.ts) supplies the same wrist and opening to both the
  drawing and the shadow. Check that the thumb meets the roller and the cuff stays behind the lip.
