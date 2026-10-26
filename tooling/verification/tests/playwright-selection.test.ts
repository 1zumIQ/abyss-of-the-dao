import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { onlySelectsStandaloneFixtures } from '../../../e2e/fixtures/standalone-selection';

describe('standalone browser selection', () => {
  let testDirectory: string;

  beforeEach(() => {
    testDirectory = join(mkdtempSync(join(tmpdir(), 'daoyuan-browser-selection-')), 'e2e');
    mkdirSync(testDirectory);
    for (const file of ['shared-toast.spec.ts', 'shared-mobile-shell.spec.ts', 'modal-layout-parity.spec.ts']) {
      writeFileSync(join(testDirectory, file), '');
    }
  });

  afterEach(() => rmSync(join(testDirectory, '..'), { recursive: true, force: true }));

  it.each([
    ['test', 'e2e/shared-toast.spec.ts'],
    ['test', './e2e/shared-toast.spec.ts:25:1', 'e2e/shared-mobile-shell.spec.ts'],
    ['test', 'shared-toast.spec.ts', '--project=chromium-mobile', '--grep', 'actions', '--workers', '1'],
    ['test', '--reporter=json', '--output', '/tmp/browser-results', '--shard=1/2', 'e2e/shared-toast.spec.ts'],
  ])('skips app startup for an explicit fixture selection: %j', (...arguments_) => {
    expect(onlySelectsStandaloneFixtures(arguments_, testDirectory)).toBe(true);
  });

  it('accepts an absolute fixture selector', () => {
    expect(onlySelectsStandaloneFixtures(['test', join(testDirectory, 'shared-toast.spec.ts')], testDirectory)).toBe(true);
  });

  it.each([
    ['test'],
    ['test', 'e2e'],
    ['test', 'shared-.*'],
    ['test', 'e2e/shared-toast.spec.ts', 'e2e/modal-layout-parity.spec.ts'],
    ['test', '--grep', 'e2e/shared-toast.spec.ts'],
    ['test', 'e2e/modal-layout-parity.spec.ts', '--grep', 'e2e/shared-toast.spec.ts'],
    ['test', '--project', 'e2e/shared-toast.spec.ts'],
    ['test', '--unknown-option', 'e2e/shared-toast.spec.ts'],
    ['test', '--', 'e2e/shared-toast.spec.ts'],
    ['test', 'e2e/shared-toast.spec.ts', '--ui'],
    ['test', 'missing/shared-toast.spec.ts'],
    ['test-server', 'e2e/shared-toast.spec.ts'],
  ])('keeps app startup for broad, mixed, or unrecognized selection: %j', (...arguments_) => {
    expect(onlySelectsStandaloneFixtures(arguments_, testDirectory)).toBe(false);
  });

  it.each(['nested/shared-toast.spec.ts', 'shared-toastXspec.ts'])('retains startup when the selector also matches an unowned file: %s', (file) => {
    mkdirSync(join(testDirectory, 'nested'));
    writeFileSync(join(testDirectory, file), '');
    expect(onlySelectsStandaloneFixtures(['test', 'shared-toast.spec.ts'], testDirectory)).toBe(false);
  });
});
