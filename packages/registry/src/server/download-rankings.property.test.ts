import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import type { RuntimeCache } from '@daoyuan/cache/contracts';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import { registrySnapshotDescriptorWireSchemaV1 } from '@daoyuan/domain/registry/authority';
import { decodeRegistryIndexWire } from '@daoyuan/domain/registry/snapshot';

import type { ArtifactDownloadCountAuthority } from './artifact-download-metrics';
import { createDownloadRankingService } from './download-rankings';
import type { MaterializedRegistrySnapshot } from './materialized/registry-reader';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageIds = [`mod:${publisherId}.alpha`, `mod:${publisherId}.beta`] as const;
const sha = (character: string) => character.repeat(64);
const startMs = Date.parse('2026-07-24T12:00:00.000Z');

function registrySnapshot(): MaterializedRegistrySnapshot {
  const index = decodeRegistryIndexWire({
    schemaVersion: 1,
    cardManifests: [],
    packages: packageIds.map((packageId, index) => ({
      packageId,
      type: 'mod',
      availability: 'available',
      publisher: { publisherId, currentDisplayName: 'Fixture publisher', currentAvatarUrl: null },
      releases: [{
        version: '1.0.0',
        availability: 'available',
        displayName: 'Release 1.0.0',
        summary: 'Download ranking fixture',
        tags: ['story'],
        publishedAt: '2026-07-20T00:00:00.000000Z',
        counts: {
          dependencies: 1, conflicts: 0, worldbookEntries: 1, characterEntries: 0, regexEntries: 0, styles: 0, assets: 0,
        },
        dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
        conflicts: {},
        releaseDocument: {
          pathname: `packages/018f0000-0000-7000-8000-00000000000${index + 1}/releases/1.0.0/release-document.json`,
          sha256: sha('b'),
          byteLength: 1_024,
          mediaType: 'application/json',
        },
        artifact: { sha256: sha('c'), byteLength: 2_048, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
        thumbnail: null,
      }],
    })),
  });
  const indexSha256 = sha('e');
  const descriptor = registrySnapshotDescriptorWireSchemaV1.parse({
    schemaVersion: 1,
    trustDomain: 'preview',
    generation: '42',
    createdAt: '2026-07-20T00:00:00.000Z',
    expiresAt: '2026-07-27T00:00:00.000Z',
    contentBaseUrl: 'https://workshop-content.example/',
    indexPath: `workshop-static/registry/v1/indexes/${indexSha256}.json`,
    indexSha256,
    indexByteLength: 1,
    signature: { algorithm: 'Ed25519', keyId: 'preview-registry-v1', value: 'A'.repeat(86) },
  });
  return Object.freeze({ descriptor, index });
}

/** One step of the schedule: isolates start reads, the authority counts and replies, caches write. */
type Step =
  | Readonly<{ kind: 'read'; isolate: 0 | 1 }>
  | Readonly<{ kind: 'reply'; pick: number }>
  | Readonly<{ kind: 'download'; packageIndex: 0 | 1; by: number }>
  | Readonly<{ kind: 'tick' }>
  | Readonly<{ kind: 'background'; pick: number }>
  | Readonly<{ kind: 'cache'; pick: number }>;

const stepArb: fc.Arbitrary<Step> = fc.oneof(
  { weight: 3, arbitrary: fc.record({ kind: fc.constant('read' as const), isolate: fc.constantFrom(0 as const, 1 as const) }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant('reply' as const), pick: fc.nat(7) }) },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant('download' as const),
      packageIndex: fc.constantFrom(0 as const, 1 as const),
      by: fc.integer({ min: 1, max: 3 }),
    }),
  },
  { weight: 1, arbitrary: fc.constant({ kind: 'tick' } as const) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('background' as const), pick: fc.nat(7) }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant('cache' as const), pick: fc.nat(7) }) },
);

async function settle() {
  for (let turn = 0; turn < 40; turn += 1) await Promise.resolve();
}

describe('download ranking counts', () => {
  it('never shows an isolate a lower count than a read it already completed, whatever order replies and cache writes arrive in', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(stepArb, { minLength: 6, maxLength: 40, size: 'medium' }), async (steps) => {
        let nowMs = startMs;
        const authority = new Map<string, number>(packageIds.map((packageId) => [packageId, 0]));
        const replies: Array<() => void> = [];
        const counts: ArtifactDownloadCountAuthority = {
          record: async () => undefined,
          // The authority's answer is fixed when it runs; its reply may arrive after later ones.
          readSnapshot: () => {
            const snapshot = { asOf: new Date(nowMs).toISOString(), counts: new Map(authority) };
            return new Promise((resolve) => {
              replies.push(() => resolve(snapshot));
            });
          },
        };
        // Runtime Cache reads and writes are I/O too: each takes effect when the schedule delivers it.
        const stored = new Map<string, unknown>();
        const cacheOperations: Array<() => void> = [];
        const cache: RuntimeCache = {
          get: (key: string) => new Promise((resolve) => {
            cacheOperations.push(() => resolve(stored.get(key) ?? null));
          }),
          set: (key: string, value: unknown) => new Promise<void>((resolve) => {
            cacheOperations.push(() => {
              stored.set(key, value);
              resolve();
            });
          }),
        } as unknown as RuntimeCache;
        const background: Array<() => Promise<void>> = [];
        const registry = registrySnapshot();
        const isolates = [0, 1].map(() => createDownloadRankingService({
          environment: 'preview',
          readCurrent: async () => ({
            indexSha256: registry.descriptor.indexSha256,
            hasVerifiedIndex: false,
            loadSnapshot: async () => registry,
          }),
          counts,
          cache,
          background: { schedule: (task) => background.push(task) },
          now: () => nowMs,
        }));

        let clock = 0;
        const observed: Array<{ startedAt: number; endedAt?: number; counts?: ReadonlyMap<string, number> }> = [];
        const pending: Promise<unknown>[] = [];
        const read = (isolate: 0 | 1) => {
          const record: (typeof observed)[number] = { startedAt: clock };
          // Only the first isolate's reads are compared; the second competes for the shared cache.
          if (isolate === 0) observed.push(record);
          pending.push(isolates[isolate]!.readPackages(packageIds).then(({ data }) => {
            record.endedAt = clock;
            record.counts = new Map(data.items.map(({ packageId, downloadCount }) => [packageId, downloadCount]));
          }));
        };

        for (const step of steps) {
          clock += 1;
          switch (step.kind) {
            case 'read': read(step.isolate); break;
            case 'reply': if (replies.length > 0) replies.splice(step.pick % replies.length, 1)[0]!(); break;
            case 'download': {
              const packageId = packageIds[step.packageIndex];
              authority.set(packageId, authority.get(packageId)! + step.by);
              break;
            }
            case 'tick': nowMs += 1; break;
            case 'background': if (background.length > 0) void background.splice(step.pick % background.length, 1)[0]!(); break;
            case 'cache': if (cacheOperations.length > 0) cacheOperations.splice(step.pick % cacheOperations.length, 1)[0]!(); break;
          }
          await settle();
        }
        // Every reply and cache operation arrives in the end, so every read completes.
        while (replies.length > 0 || cacheOperations.length > 0) {
          clock += 1;
          (cacheOperations.shift() ?? replies.shift())!();
          await settle();
        }
        await Promise.all(pending);

        for (const earlier of observed) {
          for (const later of observed) {
            if (later.startedAt <= earlier.endedAt!) continue;
            for (const packageId of packageIds) {
              expect(later.counts!.get(packageId)!).toBeGreaterThanOrEqual(earlier.counts!.get(packageId)!);
            }
          }
        }
      }),
      { numRuns: 300, seed: 20261217 },
    );
  });
});

describe('download ranking cache lifetime', () => {
  it('serves a remembered or cached snapshot only while it can still be shared for at least one second', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.record({
          advanceMs: fc.oneof(fc.integer({ min: 0, max: 301_000 }), fc.constantFrom(999, 1_000, 1_001, 294_999, 295_000, 295_001)),
          isolate: fc.constantFrom(0 as const, 1 as const),
          authorityLagMs: fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 20_000 })),
        }), { minLength: 1, maxLength: 10 }),
        async (reads) => {
          let nowMs = startMs;
          let lagMs = 0;
          let authorityReads = 0;
          const counts: ArtifactDownloadCountAuthority = {
            record: async () => undefined,
            readSnapshot: async () => {
              authorityReads += 1;
              return { asOf: new Date(nowMs - lagMs).toISOString(), counts: new Map(packageIds.map((id) => [id, 1])) };
            },
          };
          const stored = new Map<string, unknown>();
          const cache = {
            get: async (key: string) => stored.get(key) ?? null,
            set: async (key: string, value: unknown) => { stored.set(key, value); },
          } as unknown as RuntimeCache;
          const registry = registrySnapshot();
          const isolates = [0, 1].map(() => createDownloadRankingService({
            environment: 'preview',
            readCurrent: async () => ({
              indexSha256: registry.descriptor.indexSha256,
              hasVerifiedIndex: false,
              loadSnapshot: async () => registry,
            }),
            counts,
            cache,
            background: { schedule: (task) => { void task(); } },
            now: () => nowMs,
          }));

          for (const read of reads) {
            nowMs += read.advanceMs;
            lagMs = read.authorityLagMs;
            const before = authorityReads;
            const { cache: served } = await isolates[read.isolate]!.readPackages(packageIds);
            await settle();
            // Only a snapshot the authority produced for this very read may be served unshareable.
            if (authorityReads === before) expect(served.sharedMaxAgeSeconds).toBeGreaterThanOrEqual(1);
            expect(served.sharedMaxAgeSeconds).toBeLessThanOrEqual(296);
          }
        },
      ),
      { numRuns: 200, seed: 20261221 },
    );
  });
});
