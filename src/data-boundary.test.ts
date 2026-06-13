import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

describe('runtime data boundary', () => {
  it('does not keep generated public data artifacts in the repository', () => {
    expect(existsSync(join(root, 'public/data'))).toBe(false);
  });
});
