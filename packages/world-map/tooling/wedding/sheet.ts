import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MADE, onGpu } from '../kit/browser';

const folder = path.join(MADE, 'wedding');
mkdirSync(folder, { recursive: true });
await onGpu<typeof import('./draw')>('wedding/draw.ts', 'draw', [], (bytes) => { writeFileSync(path.join(folder, 'sheet.png'), bytes); });
