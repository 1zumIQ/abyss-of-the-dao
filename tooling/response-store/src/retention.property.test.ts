import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  DEFAULT_SETTLE_MS,
  classifyPrefixes,
  isVersionId,
  type Deployment,
  type WorkerVersion,
} from './retention';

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
