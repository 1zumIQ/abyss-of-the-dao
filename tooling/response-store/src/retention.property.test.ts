import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  DEFAULT_SETTLE_MS,
  classifyPrefixes,
  isVersionId,
  retireVersions,
  RetirementInterruptedError,
  type CacheBucket,
  type Deployment,
  type RetirementReceipt,
  type WorkerVersion,
} from './retention';
import { runPromise } from '@daoyuan/effect-kit/run';

function uuidFor(index: number): string {
  const hex = index.toString(16).padStart(12, '0');
  return `019b1022-8a8e-7a86-96e8-${hex}`;
}

describe('Response-Store prefix retention safety invariants', () => {
  it('NEVER retires active, rollback-protected, explicitly retained, unknown, or unsettled prefixes', () => {
    const baseMs = Date.UTC(2026, 5, 1, 0, 0, 0);
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 8 }),
        fc.integer({ min: 0, max: 4 }),
        fc.integer({ min: 0, max: DEFAULT_SETTLE_MS * 3 }),
        fc.boolean(),
        (deploymentCount, rollbackDepth, ageMs, includeUnknownPrefix) => {
          const versions: WorkerVersion[] = [];
          const deployments: Deployment[] = [];
          for (let i = 0; i < deploymentCount; i += 1) {
            const id = uuidFor(i + 1);
            const createdIso = new Date(baseMs + i * 60_000).toISOString();
            versions.push({ id, createdOn: createdIso });
            deployments.push({ createdOn: createdIso, versionIds: [id] });
          }

          const newestDeploymentMs = baseMs + (deploymentCount - 1) * 60_000;
          const now = newestDeploymentMs + ageMs;
          const activeId = uuidFor(deploymentCount);
          const protectedRollbackIds = new Set<string>();
          for (let offset = 1; offset <= rollbackDepth; offset += 1) {
            const idx = deploymentCount - offset;
            if (idx >= 1) protectedRollbackIds.add(uuidFor(idx));
          }
          const pinnedId = uuidFor(1);

          const prefixes = [
            ...versions.map((v) => `runtime-cache/${v.id}/`),
            ...(includeUnknownPrefix ? ['runtime-cache/not-a-uuid/', `runtime-cache/${uuidFor(999)}/`] : []),
          ];

          const results = classifyPrefixes({
            prefixes,
            deployments: [...deployments].reverse(), // Arbitrary input order
            versions,
            policy: { rollbackDepth, retain: [pinnedId], settleMs: DEFAULT_SETTLE_MS },
            now,
          });

          for (const item of results) {
            if (item.versionId === activeId) {
              expect(item.class).toBe('active');
            }
            if (item.versionId && (protectedRollbackIds.has(item.versionId) || item.versionId === pinnedId)) {
              expect(item.class).not.toBe('retired');
            }
            if (item.versionId === null || item.versionId === uuidFor(999)) {
              expect(item.class).toBe('unknown');
            }
            if (ageMs < DEFAULT_SETTLE_MS && item.versionId === uuidFor(deploymentCount - 1)) {
              expect(item.class).not.toBe('retired');
            }
          }
        },
      ),
      { numRuns: 200, seed: 20261224 },
    );

    expect(isVersionId(uuidFor(1))).toBe(true);
    expect(isVersionId('not-a-uuid')).toBe(false);
  });
});

type DeleteFault = 'ok' | 'none' | 'partial';

/**
 * An in-memory R2 bucket: 1,000-key list pages, bulk deletes that fail per the
 * script (a partial failure deletes every other key, then throws), and one
 * listing failure at a chosen call.
 */
function memoryBucket(objects: Map<string, number>, deleteFaults: readonly DeleteFault[], failingList: number | null) {
  let deletes = 0;
  let lists = 0;
  const bucket: CacheBucket = {
    async list({ prefix, cursor }) {
      if (lists++ === failingList) throw new Error('list failed');
      const keys = [...objects.keys()].filter((key) => key.startsWith(prefix)).sort();
      const start = cursor === undefined ? 0 : Number(cursor);
      const page = keys.slice(start, start + 1000);
      return {
        objects: page.map((key) => ({ key, size: objects.get(key)! })),
        prefixes: [],
        ...(start + 1000 < keys.length ? { cursor: String(start + 1000) } : {}),
      };
    },
    async delete(keys) {
      const fault = deleteFaults[deletes++ % Math.max(deleteFaults.length, 1)] ?? 'ok';
      if (fault === 'none') throw new Error('bulk delete failed');
      keys.forEach((key, index) => {
        if (fault === 'ok' || index % 2 === 0) objects.delete(key);
      });
      if (fault === 'partial') throw new Error('bulk delete partially failed');
    },
  };
  return bucket;
}

describe('Response-Store retirement receipts', () => {
  it('count every deleted object and byte exactly once, through failed and partial bulk deletes and interrupted listings', async () => {
    const baseMs = Date.UTC(2026, 5, 1);
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.constantFrom(0, 1, 7, 999, 1_000, 1_001, 2_345), { minLength: 1, maxLength: 3 }),
        fc.array(fc.constantFrom<DeleteFault>('ok', 'ok', 'none', 'partial'), { maxLength: 5 }),
        fc.option(fc.nat({ max: 12 }), { nil: null }),
        async (counts, deleteFaults, failingList) => {
          const targets = counts.map((_, index) => ({ versionId: uuidFor(index + 1), layouts: ['r2-v2'] }));
          const objects = new Map<string, number>();
          const initial = targets.map(({ versionId }, index) => {
            const keys = Array.from({ length: counts[index]! }, (_, item) => `runtime-cache/${versionId}/r2-v2/${item}`);
            keys.forEach((key, item) => objects.set(key, (item % 7) + 1));
            return new Map(keys.map((key) => [key, objects.get(key)!]));
          });
          const activeId = uuidFor(100);
          const source = {
            deployments: async () => [{ createdOn: new Date(baseMs + 60_000).toISOString(), versionIds: [activeId] }],
            versions: async () => [...targets.map(({ versionId }) => ({ versionId, createdOn: new Date(baseMs).toISOString() })), {
              versionId: activeId, createdOn: new Date(baseMs + 60_000).toISOString(),
            }].map(({ versionId, createdOn }) => ({ id: versionId, createdOn })),
          };

          let receipt: RetirementReceipt;
          let interrupted = false;
          try {
            receipt = await runPromise(retireVersions({
              bucket: memoryBucket(objects, deleteFaults, failingList),
              source,
              policy: { rollbackDepth: 0, retain: [], settleMs: 0 },
              targets,
              now: baseMs + 120_000,
            }));
          } catch (error) {
            expect(error).toBeInstanceOf(RetirementInterruptedError);
            receipt = (error as RetirementInterruptedError).receipt;
            interrupted = true;
          }

          receipt.versions.forEach((version, index) => {
            const before = initial[index]!;
            const left = [...before.keys()].filter((key) => objects.has(key));
            const deleted = [...before.keys()].filter((key) => !objects.has(key));
            const deletedBytes = deleted.reduce((total, key) => total + before.get(key)!, 0);
            if (interrupted && index === receipt.versions.length - 1) {
              // The interrupted version may not know about every deletion, but never claims one that did not happen.
              expect(version).toMatchObject({ outcome: 'incomplete', remainingObjects: null });
              expect(version.objectsDeleted).toBeLessThanOrEqual(deleted.length);
              expect(version.bytesDeleted).toBeLessThanOrEqual(deletedBytes);
              return;
            }
            expect(version.versionId).toBe(targets[index]!.versionId);
            expect(version.remainingObjects).toBe(left.length);
            expect(version.objectsDeleted).toBe(deleted.length);
            expect(version.bytesDeleted).toBe(deletedBytes);
            const failedKeys = version.failures.map(({ key }) => key);
            expect(new Set(failedKeys).size).toBe(failedKeys.length);
            for (const key of failedKeys) expect(objects.has(key)).toBe(true);
            expect(version.outcome).toBe(before.size === 0 ? 'already-absent'
              : left.length === 0 && failedKeys.length === 0 ? 'removed' : 'incomplete');
          });
          if (!interrupted) expect(receipt.versions).toHaveLength(targets.length);
        },
      ),
      { numRuns: 100, seed: 20261225 },
    );
  });
});
