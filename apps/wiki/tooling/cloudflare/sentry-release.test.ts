import { readSentryUploadConfiguration } from '@daoyuan/cli/sentry';
import { describe, expect, it, vi } from 'vitest';

import { parseWikiSentryReleaseReconciliation, reconcileWikiSentryRelease } from './sentry-release';

const VERSION = 'e5f34595-f76f-4ae1-ae37-e53a217d23f4';
const COMMIT = 'aecee0b42901093a8fa44d51f01c9998b4cf2b94';
const ARGS = ['--target', 'production', '--version', VERSION, '--commit', COMMIT, '--deployed-at', '2026-10-22T15:03:44.097Z'];

describe('Wiki Sentry release reconciliation', () => {
  it('accepts an exact deployed version, commit and deployment time', () => {
    expect(parseWikiSentryReleaseReconciliation([
      ...ARGS, '--dry-run',
    ])).toEqual({
      target: 'production',
      version: VERSION,
      commit: COMMIT,
      deployedAt: new Date('2026-10-22T15:03:44.097Z'),
      dryRun: true,
    });
  });

  it.each([
    [[...ARGS, '--commit', 'main-cf']],
    [['--target', 'production', '--version', VERSION, '--commit', COMMIT]],
  ])('rejects an ambiguous request: %j', (args) => {
    expect(() => parseWikiSentryReleaseReconciliation(args)).toThrow('Usage:');
  });

  it('plans a dry run without credentials or Sentry writes', async () => {
    const record = vi.fn(async () => undefined);
    const readConfiguration = vi.fn(async () => {
      throw new Error('a dry run must not read credentials');
    });

    await expect(reconcileWikiSentryRelease(
      parseWikiSentryReleaseReconciliation([...ARGS, '--dry-run']),
      record,
      readConfiguration,
    )).resolves.toEqual({
      target: 'production',
      version: VERSION,
      commit: COMMIT,
      deployedAt: '2026-10-22T15:03:44.097Z',
      applied: false,
    });
    expect(record).not.toHaveBeenCalled();
  });

  it('records an existing Scripts release with its original source and deployment time', async () => {
    const record = vi.fn(async () => undefined);

    await expect(reconcileWikiSentryRelease(
      parseWikiSentryReleaseReconciliation([...ARGS, '--version', '20261022093056-93dbefb']),
      record,
      () => readSentryUploadConfiguration('/nonexistent', 'production', { SENTRY_AUTH_TOKEN: 'sentry-test-token' }),
    )).resolves.toMatchObject({ applied: true });

    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ org: 'mayuworld', project: 'daoyuan-workshop' }),
      '20261022093056-93dbefb',
      'production',
      { commit: COMMIT, deployedAt: new Date('2026-10-22T15:03:44.097Z') },
    );
  });
});
