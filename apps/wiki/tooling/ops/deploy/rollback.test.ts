import { runCommand } from '@daoyuan/cli/command';
import { createTestOperationContext } from '@daoyuan/cli/operation-testing';
import { describe, expect, it, vi } from 'vitest';

import check from './check';
import rollback from './rollback';

vi.mock('@daoyuan/cli/command', () => ({ runCommand: vi.fn(async () => undefined) }));

const version = '00000000-0000-4000-8000-000000000000';

describe('wiki.deploy.rollback', () => {
  it('reports the Worker and version without --apply', async () => {
    const { context, steps } = await createTestOperationContext({ workspaceRoot: '/nonexistent' });
    await expect(rollback.run({ target: 'production', app: 'wiki', version, apply: false }, context)).resolves.toEqual({
      status: 'passed',
      data: { app: 'wiki', target: 'production', worker: 'daoyuan-wiki', version, applied: false },
    });
    expect(steps.map((step) => [step.name, step.status])).toEqual([['apply-rollback', 'skipped']]);
    expect(runCommand).not.toHaveBeenCalled();
  });

  it('blocks an applied rollback without the target deployment input', async () => {
    const { context } = await createTestOperationContext({ workspaceRoot: '/nonexistent' });
    await expect(rollback.run({ target: 'preview', app: 'wiki', version, apply: true }, context)).rejects.toMatchObject({
      status: 'blocked',
      missing: ['apps/wiki/.env.cloudflare.preview'],
    });
    expect(runCommand).not.toHaveBeenCalled();
  });
});

describe('wiki.deploy.check', () => {
  it('blocks before building without the target deployment input', async () => {
    const { context, steps } = await createTestOperationContext({ workspaceRoot: '/nonexistent' });
    await expect(check.run({ target: 'preview', app: 'wiki' }, context)).rejects.toMatchObject({ status: 'blocked' });
    expect(steps.map((step) => step.name)).toEqual(['read-deployment-input']);
    expect(runCommand).not.toHaveBeenCalled();
  });
});
