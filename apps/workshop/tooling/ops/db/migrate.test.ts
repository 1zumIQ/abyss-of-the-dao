import { createTestOperationContext } from '@daoyuan/cli/operation-testing';
import { describe, expect, it, vi } from 'vitest';

import migrate, { pendingWorkshopMigrations } from './migrate';

vi.mock('../../database/remote-preflight', () => ({
  formatWorkshopRemotePreflightFailure: () => 'Workshop remote database preflight failed: REMOTE_PREFLIGHT_FAILED.',
  runWorkshopRemoteDatabasePreflight: vi.fn(async () => {
    throw new Error('connect ECONNREFUSED db.internal.example:5432');
  }),
}));

const plan = ['a', 'b', 'c'].map((tag) => ({ tag, hash: `${tag}-hash`, folderMillis: 1, statements: [], phase: 'expand' as const }));

describe('pendingWorkshopMigrations', () => {
  it('lists migrations past a matching waterline', () => {
    expect(pendingWorkshopMigrations('preview', plan, { entryCount: 1, waterline: { hash: 'a-hash' } }))
      .toEqual({ alreadyAppliedCount: 1, pending: ['b', 'c'] });
    expect(pendingWorkshopMigrations('preview', plan, { entryCount: 0, waterline: null }).pending).toEqual(['a', 'b', 'c']);
  });

  it('fails on a journal ahead of or diverged from the repository lineage', () => {
    expect(() => pendingWorkshopMigrations('preview', plan, { entryCount: 4, waterline: { hash: 'x' } }))
      .toThrow('journal is ahead');
    expect(() => pendingWorkshopMigrations('preview', plan, { entryCount: 2, waterline: { hash: 'a-hash' } }))
      .toThrow('waterline does not match');
  });
});

describe('workshop.db.migrate', () => {
  it('blocks without the target database file and never reports driver messages', async () => {
    const missing = await createTestOperationContext({ workspaceRoot: '/nonexistent' });
    await expect(migrate.run({ target: 'preview', apply: false }, missing.context)).rejects.toMatchObject({
      status: 'blocked',
      missing: ['apps/workshop/.env.database.preview'],
    });

    const { context, steps } = await createTestOperationContext({
      environment: { DAOYUAN_WORKSHOP_DATABASE_ENV_FILE: new URL('../../../.env.database.preview.example', import.meta.url).pathname },
    });
    await expect(migrate.run({ target: 'preview', apply: false }, context)).rejects.toThrow('REMOTE_PREFLIGHT_FAILED');
    expect(steps.map((step) => [step.name, step.status])).toEqual([['resolve-connection', 'passed'], ['read-journal', 'failed']]);
    expect(JSON.stringify(steps)).not.toContain('db.internal.example');
  });
});
