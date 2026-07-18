import { describe, expect, it } from '@jest/globals';

import {
  ResourcePathError,
  formatPackageResourceReference,
  resolvePackageResourceReference,
  tryResolvePackageResourceReference,
} from './resource-path';

describe('package resource paths', () => {
  it.each([
    ['README.md', './assets/snow.webp', 'assets/snow.webp'],
    ['assets/theme.css', './snow.webp', 'assets/snow.webp'],
    ['assets/themes/night.css', '../../assets/snow.webp', 'assets/snow.webp'],
    ['assets/theme.css', '../assets/./snow.webp', 'assets/snow.webp'],
  ])('resolves %s + %s to a canonical package path', (sourcePath, reference, expected) => {
    expect(resolvePackageResourceReference(sourcePath, reference)).toBe(expected);
  });

  it.each([
    ['README.md', '../snow.webp', 'REFERENCE_OUTSIDE_PACKAGE'],
    ['README.md', '/assets/snow.webp', 'ABSOLUTE_REFERENCE'],
    ['README.md', '//cdn.example/snow.webp', 'EXTERNAL_REFERENCE'],
    ['README.md', 'https://cdn.example/snow.webp', 'EXTERNAL_REFERENCE'],
    ['README.md', './assets\\snow.webp', 'BACKSLASH_NOT_ALLOWED'],
    ['README.md', './assets//snow.webp', 'EMPTY_PATH_SEGMENT'],
    ['README.md', './assets/snow.webp?v=1', 'QUERY_OR_FRAGMENT_NOT_ALLOWED'],
    ['README.md', './assets/snow.webp#hero', 'QUERY_OR_FRAGMENT_NOT_ALLOWED'],
    ['README.md', '', 'EMPTY_REFERENCE'],
  ])('rejects unsafe reference %s + %s', (sourcePath, reference, code) => {
    let error: unknown;
    try {
      resolvePackageResourceReference(sourcePath, reference);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ResourcePathError);
    expect(error).toMatchObject({ code });
  });

  it('returns null only for unsupported or unsafe references', () => {
    expect(tryResolvePackageResourceReference('README.md', 'data:image/png;base64,AA')).toBeNull();
    expect(tryResolvePackageResourceReference('README.md', '../snow.webp')).toBeNull();
    expect(tryResolvePackageResourceReference('README.md', './assets/snow.webp')).toBe(
      'assets/snow.webp',
    );
  });

  it.each([
    ['README.md', 'assets/snow.webp', './assets/snow.webp'],
    ['assets/theme.css', 'assets/snow.webp', './snow.webp'],
    ['assets/themes/night.css', 'assets/snow.webp', '../snow.webp'],
    ['docs/readme.md', 'assets/snow.webp', '../assets/snow.webp'],
  ])('formats a canonical relative reference from %s to %s', (sourcePath, targetPath, expected) => {
    expect(formatPackageResourceReference(sourcePath, targetPath)).toBe(expected);
  });

  it('uses stable error codes for invalid canonical paths', () => {
    let sourceError: unknown;
    let targetError: unknown;
    try {
      formatPackageResourceReference('./README.md', 'assets/snow.webp');
    } catch (caught) {
      sourceError = caught;
    }
    try {
      formatPackageResourceReference('README.md', './assets/snow.webp');
    } catch (caught) {
      targetError = caught;
    }
    expect(sourceError).toMatchObject({ code: 'INVALID_SOURCE_PATH' });
    expect(targetError).toMatchObject({ code: 'INVALID_TARGET_PATH' });
  });

  it('round-trips the longest legal asset path even when ./ makes the reference longer', () => {
    const targetPath = [
      'assets',
      'a'.repeat(64),
      'b'.repeat(64),
      'c'.repeat(64),
      `${'d'.repeat(33)}.webp`,
    ].join('/');
    const reference = formatPackageResourceReference('README.md', targetPath);

    expect(targetPath).toHaveLength(240);
    expect(reference).toHaveLength(242);
    expect(resolvePackageResourceReference('README.md', reference)).toBe(targetPath);
  });

  it('round-trips the maximal deep relative shape accepted by canonical endpoints', () => {
    const sourcePath = `${Array.from({ length: 119 }, () => 'a').join('/')}/s`;
    const targetPath = `${Array.from({ length: 119 }, () => 'b').join('/')}/t`;
    const reference = formatPackageResourceReference(sourcePath, targetPath);

    expect(sourcePath).toHaveLength(239);
    expect(targetPath).toHaveLength(239);
    expect(reference).toHaveLength(596);
    expect(resolvePackageResourceReference(sourcePath, reference)).toBe(targetPath);
  });
});
