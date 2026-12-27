# The forgotten tenth storey

Run `packages/world-map/tooling/tenth/make.sh` from the repository root. Give it an absolute
folder to inspect the two AVIFs there first. The uncompressed sheets go to `.daoyuan/world-map/tenth`.

The original is the [drawing in paint.ts](paint.ts) and the [published tile](../../src/ui/art/tiles/7-56-62.avif).
[The tracing](../../src/ui/art/tenth.ts) gives the top left corner in that tile, the arch that takes a
press and the square that holds the moving shadow. If the tower is repainted, register those points
again before rebuilding the sheets.

- `tenth.avif` borrows the ninth roof and its finial. The eighth roof supplies the sloping tiles
  between the new railing and the old eaves. The join runs through the tiles so the original
  gold corners and bells stay in front. Only the building and lamp are on this sheet.
- `tenth-curtain.avif` holds the drawings inside the arch. The reader straightens and turns.
  The pause belongs to the [scene clock](../../src/ui/life/tenth.ts), so it takes one drawing.
  The wrist leads the rings across the window and the heavier folds settle last.

To inspect the flash without a press, then the reply from the press, run these from the repository root.

```bash
pnpm exec tsx packages/world-map/testing/stage/stage.ts look map 0 2.52 3 11 1280x800x1 at=-1,54,15
pnpm exec tsx packages/world-map/testing/stage/stage.ts look tenth 1.5 2.3 3.8 4.3 5.4 7.6 1280x800x1
```
