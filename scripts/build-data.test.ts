import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { getGeneratedAtForSourceFiles } from './build-data';

let tempRoot = '';

afterEach(() => {
  if (tempRoot) {
    fs.rmSync(tempRoot, { recursive: true, force: true });
    tempRoot = '';
  }
});

describe('getGeneratedAtForSourceFiles', () => {
  it('uses the newest source file mtime', () => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-data-build-'));
    const olderPath = path.join(tempRoot, 'older.txt');
    const newerPath = path.join(tempRoot, 'newer.txt');
    const older = new Date('2026-06-01T00:00:00.000Z');
    const newer = new Date('2026-06-08T00:00:00.000Z');

    fs.writeFileSync(olderPath, 'older', 'utf8');
    fs.writeFileSync(newerPath, 'newer', 'utf8');
    fs.utimesSync(olderPath, older, older);
    fs.utimesSync(newerPath, newer, newer);

    expect(getGeneratedAtForSourceFiles([olderPath, newerPath]).toISOString()).toBe(newer.toISOString());
  });
});
