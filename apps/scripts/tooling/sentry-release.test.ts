// @vitest-environment node

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  readSentryBuildMetadata,
  recordSentryRelease,
  writeSentryBuildMetadata,
} from '@daoyuan/cli/sentry';

// Resolve the CLI from its owning workspace: Scripts does not declare the CLI package.
const { SentryCli } = createRequire(import.meta.resolve('@daoyuan/cli/sentry'))('@sentry/cli') as {
  SentryCli: { prototype: { execute(arguments_: string[], live: boolean): Promise<string> } };
};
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
