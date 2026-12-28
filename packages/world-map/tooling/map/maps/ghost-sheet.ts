/** The ghosts at the water's edge. Draw each pose at four times its size, down to the loose threads of the sleeves.
 *
 *     pnpm exec tsx map/maps/ghost-sheet.ts [FOLDER]
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MADE, onGpu } from '../../kit/browser';

const folder = process.argv[2] ?? path.resolve(import.meta.dirname, '../../../src/ui/art');
const source = path.join(MADE, 'ghosts', 'sheet.png');
mkdirSync(folder, { recursive: true });
mkdirSync(path.dirname(source), { recursive: true });
await onGpu<typeof import('./ghosts')>('map/maps/ghosts.ts', 'draw', [], (bytes) => { writeFileSync(source, bytes); });
execFileSync('avifenc', ['-y', '420', '-q', '52', '--qalpha', '56', '-s', '3', '-j', '4', source, path.join(folder, 'ghosts.avif')]);
