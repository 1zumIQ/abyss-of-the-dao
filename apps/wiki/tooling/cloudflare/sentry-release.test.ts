import { afterEach, describe, expect, it, vi } from 'vitest';

import { parseWikiSentryReleaseReconciliation, reconcileWikiSentryRelease } from './sentry-release';

const VERSION = 'e5f34595-f76f-4ae1-ae37-e53a217d23f4';
const COMMIT = 'aecee0b42901093a8fa44d51f01c9998b4cf2b94';
const ARGS = ['--target', 'production', '--version', VERSION, '--commit', COMMIT];

afterEach(() => vi.restoreAllMocks());

function repository(head = COMMIT, shallow = false) {
  return { head: () => head, shallow: () => shallow };
}

describe('Wiki Sentry release reconciliation', () => {
  it('accepts an exact deployed version, commit and deployment time', () => {
    expect(parseWikiSentryReleaseReconciliation([
      ...ARGS, '--deployed-at', '2026-10-22T15:03:44.097Z', '--dry-run',
    ])).toEqual({
      target: 'production',
      version: VERSION,
      commit: COMMIT,
      deployedAt: new Date('2026-10-22T15:03:44.097Z'),
      dryRun: true,
    });
  });

  it.each([
    [['--target', 'staging', '--version', VERSION, '--commit', COMMIT]],
    [['--target', 'production', '--version', 'latest', '--commit', COMMIT]],
    [['--target', 'production', '--version', VERSION, '--commit', 'main-cf']],
    [['--target', 'production', '--version', VERSION]],
    [[...ARGS, '--deployed-at', 'yesterday']],
    [[...ARGS, '--force']],
  ])('rejects an ambiguous request: %j', (args) => {
    expect(() => parseWikiSentryReleaseReconciliation(args)).toThrow('Usage:');
  });

  it('requires the deployed commit with full history before touching Sentry', async () => {
    const record = vi.fn(async () => undefined);
    const request = parseWikiSentryReleaseReconciliation(ARGS);

    await expect(reconcileWikiSentryRelease(request, repository('0'.repeat(40)), record))
      .rejects.toThrow(`Check out the deployed commit ${COMMIT}`);
    await expect(reconcileWikiSentryRelease(request, repository(COMMIT, true), record))
      .rejects.toThrow('Fetch the full Git history');
    expect(record).not.toHaveBeenCalled();
  });

  it('plans a dry run without credentials or Sentry writes', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const record = vi.fn(async () => undefined);

    await reconcileWikiSentryRelease(
      parseWikiSentryReleaseReconciliation([...ARGS, '--deployed-at', '2026-10-22T15:03:44.097Z', '--dry-run']),
      repository(),
      record,
    );

    expect(record).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledWith(expect.stringContaining(`release ${VERSION} at ${COMMIT}, deployed at 2026-10-22T15:03:44.097Z`));
  });

  it('records the existing version with its original deployment time', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.stubEnv('SENTRY_AUTH_TOKEN', 'sentry-test-token');
    const record = vi.fn(async () => undefined);

    await reconcileWikiSentryRelease(
      parseWikiSentryReleaseReconciliation([...ARGS, '--deployed-at', '2026-10-22T15:03:44.097Z']),
      repository(),
      record,
    );

    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ org: 'mayuworld', project: 'daoyuan-workshop' }),
      VERSION,
      'production',
      { deployedAt: new Date('2026-10-22T15:03:44.097Z') },
    );
    vi.unstubAllEnvs();
  });
});
