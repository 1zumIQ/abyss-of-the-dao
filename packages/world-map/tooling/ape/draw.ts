import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MADE, onGpu } from '../kit/browser';

const folder = path.join(MADE, 'ape');
mkdirSync(folder, { recursive: true });
await onGpu<typeof import('./ink')>('ape/ink.ts', 'draw', [], (bytes, name) => {
  writeFileSync(path.join(folder, `${String(name)}.png`), bytes);
});
