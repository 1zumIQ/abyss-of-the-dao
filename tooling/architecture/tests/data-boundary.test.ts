import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolutePath = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(absolutePath);
    if (!entry.isFile()) return [];
    return [relative(root, absolutePath)];
  });
}

describe('runtime data boundary', () => {
  it('does not keep generated public data artifacts in the repository', () => {
    expect(existsSync(join(root, 'apps/wiki/public/data'))).toBe(false);
  });

  it('does not keep legacy client modal data or compatibility components', () => {
    const legacyModalFiles = [
      ['apps', 'wiki', 'src', 'data', `modal${'CharacterData'}.ts`].join('/'),
      ['apps', 'wiki', 'src', 'components', `${'Modal'}VersionState.tsx`].join('/'),
      ['apps', 'wiki', 'src', 'components', `${'Character'}Modal.tsx`].join('/'),
    ];

    for (const file of legacyModalFiles) {
      expect(existsSync(join(root, file))).toBe(false);
    }
  });

  it('keeps runtime source files away from client-side dataset fetch helpers', () => {
    const runtimeFiles = [
      'apps/wiki/src',
      'apps/scripts/src',
      'packages/catalog/src',
      'packages/catalog-data/src/server',
    ].flatMap((directory) => sourceFiles(join(root, directory))).filter((file) => {
      if (/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file)) return false;
      if (file.endsWith('.d.ts')) return false;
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
