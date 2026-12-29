/**
 * Draws the rough root, the leaves and the solid things on their sheets, as they are blocked out and as a painter is to see them.
 *
 *     pnpm exec tsx ginseng/draw.ts           all sheets, and where the leaves, the pot and the berry are held in every drawing
 *     pnpm exec tsx ginseng/draw.ts guides [NAME…]    the same drawings large, for a painter to work over, or only some of the sheets
 *     pnpm exec tsx ginseng/draw.ts study [FROM COUNT [LARGE]]     every pose with its name, or only some of them, so many times as large
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MADE, onGpu } from '../kit/browser';

const folder = path.join(MADE, 'ginseng');
mkdirSync(folder, { recursive: true });
type Ink = typeof import('./ink');
const keep = (bytes: Buffer, name: unknown) => {
  if (name !== 'holds') {
    const file = name as string;
    writeFileSync(path.join(folder, file.includes('.') ? file : `${file}.png`), bytes);
    return;
  }
  const rows = (JSON.parse(bytes.toString()) as number[][]).map((row) => row.join(', '));
  writeFileSync(path.join(import.meta.dirname, '../../src/ui/art/ginseng-holds.ts'), `/**
 * Where the leaves grow in every drawing of the root, how far its head leans to the right, where both hands meet and where its right one is: in hundredths of
 * a map unit from the spot between its soles, and of a radian. \`tooling/ginseng/draw.ts\` writes this file, so change the poses and not the numbers.
 */
export const HOLDS: readonly number[] = [
${rows.map((row) => `  ${row},`).join('\n')}
];
`);
};
if (process.argv[2] === 'guides') {
  const some = process.argv.slice(3);
  await Promise.all([onGpu<Ink>('ginseng/ink.ts', 'guides', [some], keep), onGpu<Ink>('ginseng/ink.ts', 'thingGuides', [some], keep)]);
}
else if (process.argv[2] === 'study') {
  const [from, count, large = 1] = process.argv.slice(3).map(Number);
  await Promise.all((count ? [from] : [0, 70, 140]).map((first) => onGpu<Ink>('ginseng/ink.ts', 'study', [first, count || 70, large], keep)));
}
else await onGpu<Ink>('ginseng/ink.ts', 'holds', [], keep);
