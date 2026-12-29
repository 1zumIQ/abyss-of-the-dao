/** Works on a page: the rough root in all its poses. */
import { ROOT_SHEET } from '@daoyuan/world-map/ui/tooling';
import { give, giveDrawing, openGpu } from '../kit/gpu';
import { LATER, RUNS, type RunName } from './acts';
import { drawFlesh } from './flesh';
import { AGAIN, ARMS, PAINTED_LEAVES, PAINTED_MODEL, PAINTED_ROOT, PAINTED_SMALL, PAINTED_STONES, PAINTED_THINGS } from './painted';
import { LEAVES, SMALL, STONES, THINGS } from './props';
import { bodyOf, type Arms, type Pose } from './root';

/** All drawings of some runs side by side, each with its number. */
export async function study(from: number, count: number, large = 1) {
  const all = Object.entries(RUNS).flatMap(([name, poses]) => poses.map((pose, i) => ({ pose, later: LATER[name as RunName]?.[i], name: `${name} ${i}` })));
  const some = all.slice(from, from + count);
  const [cell, scale, columns] = [192 * large, 41 * large, Math.floor(10 / large)];
  const size = [cell * columns, cell * Math.ceil(some.length / columns)] as const;
  const at = (i: number) => [i % columns * cell, Math.floor(i / columns) * cell] as const;
  const flesh = await drawFlesh(await openGpu(), some.map(({ pose, later }, i) => ({ pose, later, at: at(i) })), { size, cell: [cell, cell], foot: [cell / 2, cell * .93], scale });
  const canvas = new OffscreenCanvas(...size);
  const brush = canvas.getContext('2d')!;
  brush.fillStyle = '#4d625e';
  brush.fillRect(0, 0, ...size);
  brush.drawImage(flesh, 0, 0);
  brush.fillStyle = '#fff';
  brush.font = '13px sans-serif';
  some.forEach(({ name }, i) => { brush.fillText(name, at(i)[0] + 5, at(i)[1] + 14); });
  await giveDrawing(canvas, `study-${from}`);
}

/** What other drawings hold on to in every drawing of the root, one after the other as they lie on its two sheets. */
export async function holds() {
  const { grid: [columns, rows], runs } = ROOT_SHEET;
  const all: number[][] = Array.from({ length: columns * rows * 2 }, () => [0, 0, 0, 0, 0, 0, 0]);
  for (const [name, { from, count }] of Object.entries(runs)) {
    if (!(name in RUNS)) continue;
    const poses = RUNS[name as RunName];
    if (poses.length !== count) throw new Error(`${name} has ${poses.length} drawings and not ${count}`);
    poses.forEach((pose, i) => {
      const { crown, lean, palm, hand } = bodyOf(pose, LATER[name as RunName]?.[i]);
      all[from + i] = [...crown, lean, ...palm, ...hand].map((value) => Math.round(value * 100));
    });
  }
  await give(new TextEncoder().encode(JSON.stringify(all)), 'holds');
}

/** Hands in what a painter is to see, in the form in which `kit/paint.py` looks for it. At full quality a browser loses nothing. */
const giveGuide = async (sheet: OffscreenCanvas, name: string) => give(new Uint8Array(await (await sheet.convertToBlob({ type: 'image/webp', quality: 1 })).arrayBuffer()), `${name}.webp`);

/** The rough drawings as a painter is shown them: so many on a sheet, each in the middle of its cell, on a ground that is easy to take out again. */
export async function guides(some: readonly string[]) {
  const gpu = await openGpu();
  const guide = async (name: string, poses: readonly Readonly<{ pose: Pose; later?: Arms }>[], { columns, rows, wide, high, scale, foot }: Readonly<{ columns: number; rows: number; wide: number; high: number; scale: number; foot: readonly [number, number] }>) => {
    if (some.length && !some.includes(name)) return;
    const size = [columns * wide, rows * high] as const;
    const flesh = await drawFlesh(gpu, poses.map(({ pose, later }, i) => ({ pose, later, at: [i % columns * wide, Math.floor(i / columns) * high] })), { size, cell: [wide, high], foot: [foot[0] * wide, foot[1] * high], scale });
    const sheet = new OffscreenCanvas(...size);
    const brush = sheet.getContext('2d')!;
    brush.fillStyle = '#ff00ff';
    brush.fillRect(0, 0, ...size);
    brush.drawImage(flesh, 0, 0);
    await giveGuide(sheet, name);
  };
  /** Some drawings of some runs, as they were painted at first. */
  const drawings = (runs: Readonly<Record<string, readonly [number, number]>>) => Object.entries(runs).flatMap(([name, [first, last]]) => RUNS[name as RunName].slice(first, last + 1)
    .map((pose, i) => ({ pose, later: LATER[name as RunName]?.[first + i] })));
  const plain = ({ pose }: Readonly<{ pose: Pose }>) => ({ pose });
  const again = drawings(AGAIN).map(plain);
  // Eight of them stand for all the others on the model sheet.
  await guide('guide-model', [RUNS.climb[4], RUNS.saved[4], RUNS.wonder[2], RUNS.caught[1], RUNS.spin[1], RUNS.spin[3], RUNS.hop[4], RUNS.dare[4]].map((pose) => ({ pose })), PAINTED_MODEL);
  const { columns, rows, cell } = PAINTED_ROOT;
  const all = Object.values(RUNS).flat().map((pose) => ({ pose }));
  for (let sheet = 0; sheet * columns * rows < all.length; sheet += 1) {
    await guide(`guide-${sheet + 1}`, all.slice(sheet * columns * rows, (sheet + 1) * columns * rows), { ...PAINTED_ROOT, wide: cell, high: cell });
  }
  await guide('guide-again', again, { ...PAINTED_ROOT, wide: cell, high: cell });
  for (const [name, { runs, ...layout }] of Object.entries(ARMS)) {
    await guide(`guide-${name}`, drawings(runs), layout);
    // Where its arms are in each, those that it had before and these, with their rootlets and the berry. Where both hands would meet, and where its face is, which nothing may touch.
    const limbs = drawings(runs).map(({ pose, later }) => ({
      face: bodyOf(pose).face, palm: bodyOf(pose, later).palm,
      arms: [undefined, later].flatMap((one) => { const { arms, hairs, fruit } = bodyOf(pose, one); return [...arms, ...hairs.slice(0, 8), [fruit, fruit]]; }).map((joints) => joints.map(([x, y, , half]) => [x, y, half])),
    }));
    await give(new TextEncoder().encode(JSON.stringify(limbs)), `limbs-${name}.json`);
  }
}

/** The things that are drawn apart from it, each large in the middle of a cell of its own, and where that is, so that they can be taken off again. */
export async function thingGuides(some: readonly string[]) {
  const sheets = [['guide-things', THINGS, PAINTED_THINGS], ['guide-stones', STONES, PAINTED_STONES], ['guide-leaves', LEAVES, PAINTED_LEAVES], ['guide-small', SMALL, PAINTED_SMALL]] as const;
  for (const [name, things, { columns, rows, wide, high, times }] of sheets) {
    if (some.length && !some.includes(name)) continue;
    const sheet = new OffscreenCanvas(columns * wide, rows * high);
    const brush = sheet.getContext('2d')!;
    brush.fillStyle = '#ff00ff';
    brush.fillRect(0, 0, sheet.width, sheet.height);
    const places = things.map(({ on, cell, rooted, soil, draw }, i) => {
      const [across, down] = [cell[2] * times, cell[3] * times];
      const [left, top] = [i % columns * wide + (wide - across) / 2, Math.floor(i / columns) * high + (high - down) / 2];
      draw(brush, [left, top, cell[2], cell[3]], times);
      return { on, cell, rooted, soil, from: [left, top, across, down] };
    });
    await giveGuide(sheet, name);
    await give(new TextEncoder().encode(JSON.stringify({ wide: sheet.width, places })), `${name}.json`);
  }
}
