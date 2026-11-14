import type { EntryContentBackfillProvision } from '@daoyuan/app-manifest/provisions';
import { describe, expect, it } from 'vitest';

import { createTestCapabilityContext } from '../../kernel/testing/capability-context';
import backfill from './entry-content-backfill';

const capacity = { passed: true, overCapacityOwners: [] };

function provision(overrides: Partial<EntryContentBackfillProvision> = {}): EntryContentBackfillProvision {
  return {
    environment: async () => ({}),
    plan: async () => ({ packageCount: 0, capacity }),
    apply: async () => ({ capacity, convertedPackages: [], failedPackages: [], remainingPackageCount: 0 }),
    verify: async () => ({ verified: true }),
    close: async () => undefined,
    ...overrides,
  };
}

describe('db.entry-content-backfill progress', () => {
  it('reports each checked package during a read-only plan', async () => {
    const { context, logs } = await createTestCapabilityContext({ provision: provision({
      async plan(_environment, options) {
        options?.onProgress?.({
          phase: 'preflight', packageRecordId: 'package-a', completedPackages: 1, totalPackages: 1,
          status: 'passed', durationMs: 42,
        });
        return { packageCount: 1, capacity };
      },
    }) });

    await backfill.run({ target: 'preview', apply: false }, context);

    expect(logs).toContainEqual(expect.stringMatching(/package-a.*checked/u));
  });

  it('reports successful and failed packages before the apply receipt is returned', async () => {
    const { context, logs } = await createTestCapabilityContext({ provision: provision({
      async apply(_environment, options) {
        options.onProgress?.({
          phase: 'conversion', packageRecordId: 'package-a', completedPackages: 1, totalPackages: 2,
          status: 'passed', durationMs: 120,
        });
        expect(logs).toContainEqual(expect.stringMatching(/package-a.*converted/u));
        options.onProgress?.({
          phase: 'conversion', packageRecordId: 'package-b', completedPackages: 2, totalPackages: 2,
          status: 'failed', durationMs: 80, reason: 'Upload failed',
        });
        return {
          capacity, convertedPackages: ['package-a'],
          failedPackages: [{ packageRecordId: 'package-b', reason: 'Upload failed' }], remainingPackageCount: 1,
        };
      },
    }) });

    await backfill.run({ target: 'preview', maxPackages: '2', apply: true }, context);

    expect(logs).toContainEqual(expect.stringMatching(/package-b.*failed.*Upload failed/u));
  });
});
