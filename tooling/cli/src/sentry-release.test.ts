// @vitest-environment node

import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  readSentryBuildMetadata,
  recordSentryRelease,
  uploadSentrySourceMaps,
  writeSentryBuildMetadata,
} from './sentry';

const RELEASE = 'bff53347-68ac-4b5c-ae92-bc3a331a522c';
const COMMIT = 'a'.repeat(40);
const DEPLOYED_AT = '2026-10-22T15:03:44.000Z';
const configuration = { org: 'mayuworld', project: 'daoyuan-workshop', authToken: 'test-token' };

let invocations: string;

/**
 * A stand-in `sentry` executable that records each invocation's arguments and
 * the environment it ran with. `release view` fails with the
 * status text in `SENTRY_STUB_VIEW_STATUS`, and like the CLI exits 30 for each of them.
 */
beforeEach(async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sentry-release-'));
  const binary = join(directory, 'sentry');
  invocations = join(directory, 'invocations');
  await writeFile(invocations, '');
  await writeFile(binary, [
    '#!/bin/sh',
    `printf '%s\\n' "$*" >> '${invocations}'`,
    `printf '%s\\n' "$SENTRY_ORG/$SENTRY_PROJECT $SENTRY_AUTH_TOKEN force=$SENTRY_FORCE_ENV_TOKEN no-telemetry=$SENTRY_CLI_NO_TELEMETRY" > '${invocations}.environment'`,
    `if [ "$1 $2" = "release view" ] && [ -n "$SENTRY_STUB_VIEW_STATUS" ]; then echo "Error: Failed to get release: $SENTRY_STUB_VIEW_STATUS" >&2; exit 30; fi`,
  ].join('\n'));
  await chmod(binary, 0o755);
  vi.stubEnv('SENTRY_BINARY_PATH', binary);
});

afterEach(() => vi.unstubAllEnvs());

const sentryInvocations = async () => (await readFile(invocations, 'utf8')).split('\n').filter(Boolean);

describe('Sentry producer release attribution', () => {
  it('registers the supplied source revision and original deployment time without using local HEAD', async () => {
    await recordSentryRelease(configuration, RELEASE, 'production', {
      commit: COMMIT,
      deployedAt: new Date(DEPLOYED_AT),
    });
    expect(await sentryInvocations()).toEqual([
      `release create mayuworld/${RELEASE} --project daoyuan-workshop`,
      `release set-commits mayuworld/${RELEASE} --commit 1zumIQ/abyss-of-the-dao@${COMMIT}`,
      `release finalize mayuworld/${RELEASE} --released ${DEPLOYED_AT}`,
      `release deploy mayuworld/${RELEASE} production --finished ${DEPLOYED_AT}`,
    ]);
    // The configured token wins over a stored `sentry auth login`; the CLI sends no usage telemetry.
    expect(await readFile(`${invocations}.environment`, 'utf8'))
      .toBe('mayuworld/daoyuan-workshop test-token force=1 no-telemetry=1\n');
  });

  it('keeps the commit of a reused release while still recording its new deployment', async () => {
    const setCommits = async () => (await sentryInvocations()).filter(line => line.startsWith('release set-commits'));
    await recordSentryRelease(configuration, RELEASE, 'preview', { commit: COMMIT, keepExistingCommits: true });
    expect(await setCommits()).toEqual([]);
    expect((await sentryInvocations()).at(-1)).toBe(`release deploy mayuworld/${RELEASE} preview`);

    await writeFile(invocations, '');
    vi.stubEnv('SENTRY_STUB_VIEW_STATUS', '404 Not Found');
    await recordSentryRelease(configuration, RELEASE, 'preview', { commit: COMMIT, keepExistingCommits: true });
    expect(await setCommits()).toHaveLength(1);
  });

  it('changes nothing when Sentry cannot say whether the release exists', async () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    vi.stubEnv('SENTRY_STUB_VIEW_STATUS', '403 Forbidden');
    await expect(recordSentryRelease(configuration, RELEASE, 'preview', { commit: COMMIT, keepExistingCommits: true }))
      .rejects.toMatchObject({ end: { reason: 'exited', exitCode: 30 } });
    expect(await sentryInvocations()).toHaveLength(1);
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining('403 Forbidden'));
    stderr.mockRestore();
  });

  it('records a dirty publication without falsely associating HEAD as its source', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      await recordSentryRelease(configuration, RELEASE, 'preview', { commit: null });
      expect((await sentryInvocations()).map(line => line.split(' ').slice(0, 2).join(' '))).toEqual([
        'release create', 'release finalize', 'release deploy',
      ]);
      expect(warning).toHaveBeenCalledWith(expect.stringContaining('exact source commit association was omitted'));
    } finally {
      warning.mockRestore();
    }
  });

  it('uploads the private artifacts and waits a bounded time for Sentry to process them', async () => {
    await uploadSentrySourceMaps('/private/artifacts', configuration);
    expect(await sentryInvocations()).toEqual(['sourcemap upload /private/artifacts --wait=600']);
  });

  it('stops on a failed command, naming it', async () => {
    await writeFile(join(invocations, '..', 'sentry'), '#!/bin/sh\nexit 3\n');
    await expect(recordSentryRelease(configuration, RELEASE, 'preview', { commit: COMMIT }))
      .rejects.toMatchObject({ command: 'sentry release create', end: { reason: 'exited', exitCode: 3 } });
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
