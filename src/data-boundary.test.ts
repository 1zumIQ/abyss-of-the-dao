import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

function gitFiles(paths: string[]): string[] {
  const output = execFileSync('git', ['-C', root, 'ls-files', ...paths], {
    encoding: 'utf8',
  });
  return output
    .split('\n')
    .filter(Boolean)
    .filter((file) => existsSync(join(root, file)));
}

describe('runtime data boundary', () => {
  it('does not keep generated public data artifacts in the repository', () => {
    expect(existsSync(join(root, 'public/data'))).toBe(false);
  });

  it('does not keep legacy client modal data or compatibility components', () => {
    const legacyModalFiles = [
      ['src', 'data', `modal${'CharacterData'}.ts`].join('/'),
      ['src', 'components', `${'Modal'}VersionState.tsx`].join('/'),
      ['src', 'components', `${'Character'}Modal.tsx`].join('/'),
    ];

    for (const file of legacyModalFiles) {
      expect(existsSync(join(root, file))).toBe(false);
    }
  });

  it('keeps runtime source files away from client-side dataset fetch helpers', () => {
    const runtimeFiles = gitFiles(['src']).filter((file) => {
      if (file === 'src/data-boundary.test.ts') return false;
      if (file.endsWith('.test.ts') || file.endsWith('.test.tsx')) return false;
      return /\.(ts|tsx)$/.test(file);
    });

    for (const file of runtimeFiles) {
      const source = readFileSync(join(root, file), 'utf8');
      expect(source).not.toContain('loadCharacterData');
      expect(source).not.toContain('useCharacterDataCache');
      expect(source).not.toMatch(/data\/v(?:49|50|51)\.json/);
      expect(source).not.toContain('public/data');
    }
  });
});
