// @vitest-environment node

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SentryCli } from '@sentry/cli';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  readSentryBuildMetadata,
  recordSentryRelease,
  writeSentryBuildMetadata,
} from './sentry';

const execute = vi.spyOn(SentryCli.prototype, 'execute').mockResolvedValue('');

const RELEASE = 'bff53347-68ac-4b5c-ae92-bc3a331a522c';
const COMMIT = 'a'.repeat(40);
const configuration = { org: 'mayuworld', project: 'daoyuan-workshop', authToken: 'test-token' };

beforeEach(() => execute.mockReset().mockResolvedValue(''));

describe('Sentry producer release attribution', () => {
  it('registers the supplied source revision and original deployment time without using local HEAD', async () => {
    await recordSentryRelease(configuration, RELEASE, 'production', {
      commit: COMMIT,
      deployedAt: new Date('2026-10-22T15:03:44Z'),
    });
    expect(execute.mock.calls).toEqual([
      [['releases', 'new', RELEASE], true],
      [['releases', 'set-commits', RELEASE, '--commit', `1zumIQ/abyss-of-the-dao@${COMMIT}`], true],
      [['releases', 'finalize', RELEASE, '--released', '1792681424'], true],
      [['deploys', 'new', '--release', RELEASE, '--env', 'production', '--finished', '1792681424'], true],
    ]);
  });

  it('keeps the commit of a reused release while still recording its new deployment', async () => {
    const setCommits = () => execute.mock.calls.filter(([args]) => args[1] === 'set-commits');
    await recordSentryRelease(configuration, RELEASE, 'preview', { commit: COMMIT, keepExistingCommits: true });
    expect(setCommits()).toEqual([]);
    expect(execute.mock.calls.at(-1)?.[0].slice(0, 2)).toEqual(['deploys', 'new']);

    execute.mockReset().mockRejectedValueOnce(new Error('release not found')).mockResolvedValue('');
    await recordSentryRelease(configuration, RELEASE, 'preview', { commit: COMMIT, keepExistingCommits: true });
    expect(setCommits()).toHaveLength(1);
  });

  it('records a dirty publication without falsely associating HEAD as its source', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      await recordSentryRelease(configuration, RELEASE, 'preview', { commit: null });
      expect(execute.mock.calls.map(([args]) => args.slice(0, 2))).toEqual([
        ['releases', 'new'], ['releases', 'finalize'], ['deploys', 'new'],
      ]);
      expect(warning).toHaveBeenCalledWith(expect.stringContaining('exact source commit association was omitted'));
    } finally {
      warning.mockRestore();
    }
  });

  it('rejects source metadata from another build before publication', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sentry-build-identity-'));
    try {
      await mkdir(join(root, 'dist/server'), { recursive: true });
      await writeFile(join(root, 'dist/server/BUILD_ID'), RELEASE);
      await writeSentryBuildMetadata(root, COMMIT, true);
      await writeFile(join(root, 'dist/server/BUILD_ID'), 'another-build');
      await expect(readSentryBuildMetadata(root)).rejects.toThrow('belongs to another build');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

});
