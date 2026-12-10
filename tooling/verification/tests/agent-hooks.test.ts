import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');

describe('agent command hook', () => {
  // The hook is plain CommonJS that every agent host runs without an install,
  // and its cases live beside it for the same reason.
  it('passes its own cases', () => {
    const run = spawnSync(process.execPath, ['.agents/hooks/prevent.test.cjs'], { cwd: root, encoding: 'utf8' });

    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
  });
});
