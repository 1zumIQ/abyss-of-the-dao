import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { onlySelectsStandaloneFixtures } from '../../../e2e/fixtures/standalone-selection';
import { selectedWikiSuite, unclassifiedSpecs, wikiSuites } from '../../../e2e/fixtures/wiki-suites';

describe('standalone browser selection', () => {
  let testDirectory: string;

  beforeEach(() => {
    testDirectory = join(mkdtempSync(join(tmpdir(), 'daoyuan-browser-selection-')), 'e2e');
    mkdirSync(testDirectory);
    for (const file of ['changelog-virtualization.spec.ts', 'fortune-category-contrast.spec.ts', 'modal-layout-parity.spec.ts']) {
      writeFileSync(join(testDirectory, file), '');
    }
  });

  afterEach(() => rmSync(join(testDirectory, '..'), { recursive: true, force: true }));

  it.each([
    ['test', 'e2e/changelog-virtualization.spec.ts'],
    ['test', './e2e/changelog-virtualization.spec.ts:25:1', 'e2e/fortune-category-contrast.spec.ts'],
    ['test', 'changelog-virtualization.spec.ts', '--project=chromium-mobile', '--grep', 'actions', '--workers', '1'],
    ['test', '--reporter=json', '--output', '/tmp/browser-results', '--shard=1/2', 'e2e/changelog-virtualization.spec.ts'],
  ])('skips app startup for an explicit fixture selection: %j', (...arguments_) => {
    expect(onlySelectsStandaloneFixtures(arguments_, testDirectory)).toBe(true);
  });

  it('accepts an absolute fixture selector', () => {
    expect(onlySelectsStandaloneFixtures(['test', join(testDirectory, 'changelog-virtualization.spec.ts')], testDirectory)).toBe(true);
  });

  it.each([
    ['test'],
    ['test', 'e2e'],
    ['test', 'shared-.*'],
    ['test', 'e2e/changelog-virtualization.spec.ts', 'e2e/modal-layout-parity.spec.ts'],
    ['test', '--grep', 'e2e/changelog-virtualization.spec.ts'],
    ['test', 'e2e/modal-layout-parity.spec.ts', '--grep', 'e2e/changelog-virtualization.spec.ts'],
    ['test', '--project', 'e2e/changelog-virtualization.spec.ts'],
    ['test', '--unknown-option', 'e2e/changelog-virtualization.spec.ts'],
    ['test', '--', 'e2e/changelog-virtualization.spec.ts'],
    ['test', 'e2e/changelog-virtualization.spec.ts', '--ui'],
    ['test', 'missing/changelog-virtualization.spec.ts'],
    ['test-server', 'e2e/changelog-virtualization.spec.ts'],
  ])('keeps app startup for broad, mixed, or unrecognized selection: %j', (...arguments_) => {
    expect(onlySelectsStandaloneFixtures(arguments_, testDirectory)).toBe(false);
  });

  it('ignores dependency trees and directory symlinks like Playwright discovery', () => {
    const dependency = join(testDirectory, 'node_modules', 'fixture-package');
    mkdirSync(dependency, { recursive: true });
    writeFileSync(join(dependency, 'changelog-virtualization.spec.ts'), '');
    symlinkSync(testDirectory, join(testDirectory, 'linked-tests'), 'dir');
    expect(onlySelectsStandaloneFixtures(['test', 'changelog-virtualization.spec.ts'], testDirectory)).toBe(true);
  });

  it.each(['nested/changelog-virtualization.spec.ts', 'changelog-virtualizationXspec.ts'])('retains startup when the selector also matches an unowned file: %s', (file) => {
    mkdirSync(join(testDirectory, 'nested'));
    writeFileSync(join(testDirectory, file), '');
    expect(onlySelectsStandaloneFixtures(['test', 'changelog-virtualization.spec.ts'], testDirectory)).toBe(false);
  });
});

describe('Wiki suite selection', () => {
  it('runs every spec against every zone unless a suite is named', () => {
    expect(selectedWikiSuite(undefined)).toBeUndefined();
    expect(selectedWikiSuite('')).toBeUndefined();
  });

  it('rejects an unknown suite instead of running nothing', () => {
    expect(() => selectedWikiSuite('apps')).toThrow(/fixtures, pages, routing, layout, cross-zone/u);
    expect(() => selectedWikiSuite('toString')).toThrow(/DAOYUAN_E2E_SUITE/u);
  });

  it('starts no zone for the specs that own their fixtures', () => {
    expect(selectedWikiSuite('fixtures')).toBe(wikiSuites.fixtures);
    expect(wikiSuites.fixtures.zones).toEqual([]);
  });

  it('reports every test file Playwright would find that no suite lists', () => {
    const directory = mkdtempSync(join(tmpdir(), 'daoyuan-wiki-suites-'));
    try {
      for (const file of [
        'mobile-controls.spec.ts', 'cross-zone/workshop-tavern.spec.ts', 'new.spec.tsx', 'new.test.ts',
        'nested/new.spec.mjs', 'helper.ts', 'auth/flow.acceptance.ts', 'node_modules/package/dependency.spec.ts',
      ]) {
        mkdirSync(join(directory, file, '..'), { recursive: true });
        writeFileSync(join(directory, file), '');
      }
      symlinkSync(join(directory, 'nested'), join(directory, 'linked'), 'dir');
      expect(unclassifiedSpecs(directory)).toEqual(['nested/new.spec.mjs', 'new.spec.tsx', 'new.test.ts']);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('places each spec in one suite only', () => {
    const specs = Object.values(wikiSuites).flatMap((suite): readonly string[] => suite.specs);
    expect(new Set(specs).size).toBe(specs.length);
  });
});
