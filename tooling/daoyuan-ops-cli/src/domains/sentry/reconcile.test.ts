import { chmod, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestCapabilityContext } from '../../kernel/testing/capability-context';
import reconcile from './reconcile';
import { runPromise } from '@daoyuan/effect-kit/run';

const input = {
  target: 'preview' as const,
  version: 'e5f34595-f76f-4ae1-ae37-e53a217d23f4',
  commit: 'aecee0b42901093a8fa44d51f01c9998b4cf2b94',
  deployedAt: '2026-10-22T15:03:44.097Z',
  apply: false,
};

let invocations: string;

/**
 * A stand-in `sentry` executable, run in place of the `sentry` package's CLI,
 * that records each invocation's project, credential presence and arguments.
 */
beforeEach(async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sentry-cli-'));
  const binary = join(directory, 'sentry');
  invocations = join(directory, 'invocations');
  await writeFile(invocations, '');
  await writeFile(binary, [
    '#!/bin/sh',
    `printf '%s %s %s\\n' "$SENTRY_ORG/$SENTRY_PROJECT" "\${SENTRY_AUTH_TOKEN:+token}" "$*" >> '${invocations}'`,
  ].join('\n'));
  await chmod(binary, 0o755);
  vi.stubEnv('SENTRY_BINARY_PATH', binary);
});

afterEach(() => vi.unstubAllEnvs());

const sentryInvocations = async () => (await readFile(invocations, 'utf8')).split('\n').filter(Boolean);

describe('sentry.reconcile', () => {
  it('blocks without a Sentry credential', async () => {
    const { context } = await createTestCapabilityContext({}, { repositoryRoot: '/nonexistent' });
    await expect(runPromise(reconcile.run(input, context))).rejects.toMatchObject({ status: 'blocked', missing: ['SENTRY_AUTH_TOKEN'] });
    expect(await sentryInvocations()).toEqual([]);
  });

  it('plans without contacting Sentry', async () => {
    const { context } = await createTestCapabilityContext({}, {
      repositoryRoot: '/nonexistent',
      environment: { SENTRY_AUTH_TOKEN: 'sentry-test-token' },
    });

    const planned = await runPromise(reconcile.run(input, context));

    expect(planned).toMatchObject({ status: 'passed', data: { applied: false, project: 'daoyuan-workshop-preview' } });
    expect(JSON.stringify(planned)).not.toContain('sentry-test-token');
    expect(await sentryInvocations()).toEqual([]);
  });

  it('records the release, its exact commit and the original deployment time with apply', async () => {
    const { context } = await createTestCapabilityContext({}, {
      repositoryRoot: '/nonexistent',
      environment: { SENTRY_AUTH_TOKEN: 'sentry-test-token' },
    });

    const applied = await runPromise(reconcile.run({ ...input, apply: true }, context));

    expect(applied).toMatchObject({ status: 'passed', data: { applied: true, version: input.version } });
    expect(JSON.stringify(applied)).not.toContain('sentry-test-token');
    const release = `mayuworld/${input.version}`;
    expect(await sentryInvocations()).toEqual([
      `mayuworld/daoyuan-workshop-preview token release create ${release} --project daoyuan-workshop-preview`,
      `mayuworld/daoyuan-workshop-preview token release set-commits ${release} --commit 1zumIQ/abyss-of-the-dao@${input.commit}`,
      `mayuworld/daoyuan-workshop-preview token release finalize ${release} --released ${input.deployedAt}`,
      `mayuworld/daoyuan-workshop-preview token release deploy ${release} preview --finished ${input.deployedAt}`,
    ]);
  });
});
