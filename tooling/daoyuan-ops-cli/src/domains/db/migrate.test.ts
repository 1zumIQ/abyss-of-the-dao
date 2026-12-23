import { describe, expect, it, vi } from 'vitest';

import type { DatabaseProvision } from '@daoyuan/app-manifest/provisions';
import { createTestCapabilityContext } from '../../kernel/testing/capability-context';
import migrate, { pendingMigrations } from './migrate';
import { runPromise } from '@daoyuan/effect-kit/run';

const plan = ['a', 'b', 'c'].map((tag) => ({ tag, hash: `${tag}-hash` }));

function database(overrides: Partial<DatabaseProvision> = {}): DatabaseProvision {
  return {
    connection: async () => ({}),
    preflight: async () => ({ data: { databaseName: 'db', roleName: 'role', journal: { entryCount: 1, waterline: { hash: 'a-hash' } }, activity: {} } }),
    migrationPlan: () => plan,
    migrate: vi.fn(async () => ({ alreadyAppliedCount: 1, applied: ['b', 'c'] })),
    verifyRemote: async () => ({}),
    ...overrides,
  };
}

describe('pendingMigrations', () => {
  it('lists migrations past a matching waterline', () => {
    expect(pendingMigrations('preview', plan, { entryCount: 1, waterline: { hash: 'a-hash' } }))
      .toEqual({ alreadyAppliedCount: 1, pending: ['b', 'c'] });
    expect(pendingMigrations('preview', plan, { entryCount: 0, waterline: null }).pending).toEqual(['a', 'b', 'c']);
  });

  it('fails on a journal ahead of or diverged from the repository lineage', () => {
    expect(() => pendingMigrations('preview', plan, { entryCount: 4, waterline: { hash: 'x' } })).toThrow(/journal is ahead.*records 4, the repository has 3/u);
    expect(() => pendingMigrations('preview', plan, { entryCount: 2, waterline: { hash: 'a-hash' } }))
      .toThrow(/waterline does not match.*at migration 2 \(b\)/u);
  });
});

describe('db.migrate', () => {
  it('plans from the journal without migrating on a dry run', async () => {
    const provision = database();
    const { context, steps } = await createTestCapabilityContext({ provision });
    expect(await runPromise(migrate.run({ target: 'preview', apply: false }, context))).toEqual({
      status: 'passed',
      data: { target: 'preview', applied: false, alreadyAppliedCount: 1, pending: ['b', 'c'] },
    });
    expect(steps.map((step) => step.name)).toEqual(['resolve-connection', 'read-journal']);
    expect(provision.migrate).not.toHaveBeenCalled();
  });

  it('applies the plan with --apply', async () => {
    const { context, steps } = await createTestCapabilityContext({ provision: database() });
    expect(await runPromise(migrate.run({ target: 'preview', apply: true }, context))).toMatchObject({
      data: { applied: true, appliedMigrations: ['b', 'c'] },
    });
    expect(steps.map((step) => step.name)).toEqual(['resolve-connection', 'apply-migrations']);
  });
});
