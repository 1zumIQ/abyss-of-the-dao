import { createTestOperationContext } from '@daoyuan/cli/operation-testing';
import { describe, expect, it, vi } from 'vitest';

import reconcile from './reconcile';

const recordSentryRelease = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('@daoyuan/cli/sentry', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/cli/sentry')>(),
  recordSentryRelease,
}));

const input = {
  target: 'preview' as const,
  version: 'e5f34595-f76f-4ae1-ae37-e53a217d23f4',
  commit: 'aecee0b42901093a8fa44d51f01c9998b4cf2b94',
  deployedAt: '2026-10-22T15:03:44.097Z',
  apply: false,
};

describe('wiki.sentry.reconcile', () => {
  it('blocks without a Sentry credential', async () => {
    const { context } = await createTestOperationContext({ repositoryRoot: '/nonexistent' });
    await expect(reconcile.run(input, context)).rejects.toMatchObject({ status: 'blocked', missing: ['SENTRY_AUTH_TOKEN'] });
  });

  it('plans without writing, and records only with apply', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const { context, steps } = await createTestOperationContext({
      repositoryRoot: '/nonexistent',
      environment: { SENTRY_AUTH_TOKEN: 'sentry-test-token' },
    });
    const planned = await reconcile.run(input, context);
    expect(planned).toMatchObject({ status: 'passed', data: { recorded: false, project: 'daoyuan-workshop-preview' } });
    expect(JSON.stringify(planned)).not.toContain('sentry-test-token');
    expect(recordSentryRelease).not.toHaveBeenCalled();
    expect(steps.map((step) => step.name)).toEqual(['resolve-credentials', 'plan-release']);

    await expect(reconcile.run({ ...input, apply: true }, context)).resolves.toMatchObject({ data: { recorded: true } });
    expect(recordSentryRelease).toHaveBeenCalledWith(
      expect.objectContaining({ authToken: 'sentry-test-token' }),
      input.version,
      'preview',
      { commit: input.commit, deployedAt: new Date(input.deployedAt) },
    );
  });
});
