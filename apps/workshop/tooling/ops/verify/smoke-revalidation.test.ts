import { createTestOperationContext } from '@daoyuan/cli/operation-testing';
import { describe, expect, it } from 'vitest';

import smokeRevalidation from './smoke-revalidation';

describe('workshop.verify.smoke-revalidation', () => {
  it('rejects a partial scoped run before reading credentials', async () => {
    const { context, steps } = await createTestOperationContext({ workspaceRoot: '/nonexistent' });
    await expect(smokeRevalidation.run({ target: 'preview', page: '/workshop' }, context))
      .rejects.toMatchObject({ status: 'failed' });
    expect(steps).toMatchObject([{ name: 'validate-input', status: 'failed' }]);
  });

  it('blocks without the target Cloudflare deployment input', async () => {
    const { context, steps } = await createTestOperationContext({ workspaceRoot: '/nonexistent' });
    await expect(smokeRevalidation.run({ target: 'preview' }, context)).rejects.toMatchObject({
      status: 'blocked',
      missing: ['apps/workshop/.env.cloudflare.preview'],
    });
    expect(steps.map((step) => [step.name, step.status])).toEqual([['validate-input', 'passed'], ['prepare-trigger', 'blocked']]);
  });
});
