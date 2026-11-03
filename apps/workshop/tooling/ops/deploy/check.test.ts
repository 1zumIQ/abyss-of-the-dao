import { createTestOperationContext } from '@daoyuan/cli/operation-testing';
import { describe, expect, it, vi } from 'vitest';

import check, { invalidWorkshopDeploymentVariables } from './check';

const runWorkshopDeployment = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('../../build/run-deployment', () => ({ runWorkshopDeployment }));

describe('invalidWorkshopDeploymentVariables', () => {
  it('reads the variable names of an invalid-input error only', () => {
    expect(invalidWorkshopDeploymentVariables(new Error(
      'Invalid Cloudflare Workshop deployment input:\n- CLOUDFLARE_ACCOUNT_ID\n- PUBLIC_SITE_ORIGIN',
    ))).toEqual(['CLOUDFLARE_ACCOUNT_ID', 'PUBLIC_SITE_ORIGIN']);
    expect(invalidWorkshopDeploymentVariables(new Error('connect ECONNREFUSED'))).toBeNull();
    expect(invalidWorkshopDeploymentVariables('Invalid Cloudflare Workshop deployment input:')).toBeNull();
  });
});

describe('workshop.deploy.check', () => {
  it('blocks before the build when the deployment input is incomplete', async () => {
    const { context, steps } = await createTestOperationContext({ workspaceRoot: '/nonexistent' });
    const failure = await check.run({ target: 'preview', app: 'workshop' }, context).catch((error: unknown) => error);
    expect(failure).toMatchObject({ status: 'blocked' });
    expect(failure).toMatchObject({ missing: ['apps/workshop/.env.cloudflare.preview'] });
    expect(steps.map((step) => step.name)).toEqual(['read-deployment-input']);
    expect(runWorkshopDeployment).not.toHaveBeenCalled();
  });
});
