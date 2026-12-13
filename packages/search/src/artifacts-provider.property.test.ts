import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  decodeSearchArtifactResources,
  getArtifactSearchProvider,
  resetArtifactSearchProvider,
  type SearchArtifactIdentity,
} from '@daoyuan/search/artifacts-provider';
import { buildSearchManifest, buildSearchShards, type CatalogSearchPayload } from '@daoyuan/search/build';
import {
  canonicalizeCatalogSearchDocuments,
  searchDocumentsCodec,
  searchManifestCodec,
  validateSearchDocumentClosure,
  type CatalogSearchDocument,
} from '@daoyuan/search/contracts';
import { projectSearchDocument } from '@daoyuan/search/document';
import { SearchResourceUnavailableError, type SearchOutcome } from '@daoyuan/search/provider';
import type { SearchArtifactPolicy } from '@daoyuan/search/resource';
import { runPromise } from '@daoyuan/effect-kit/run';

const SCOPE = 'lore';
const identity: SearchArtifactIdentity = { sourceVersion: 'property', scope: SCOPE };
const utf8 = new TextEncoder();

const basePolicy = {
  manifest: searchManifestCodec,
  documents: searchDocumentsCodec,
  validateDocumentKeys: (_scope: string, documents: readonly { key: string }[], keys: ReadonlySet<string>) => (
    validateSearchDocumentClosure(documents, keys)
  ),
} satisfies SearchArtifactPolicy;
const partitionedPolicy: SearchArtifactPolicy = {
  ...basePolicy,
  documentScope: (scope) => scope.split('-')[0]!,
};

type Published = Readonly<{
  documents: readonly CatalogSearchDocument[];
  leaves: ReadonlyMap<string, readonly string[]>;
  revision: `sha256:${string}`;
  bytes: ReadonlyMap<string, Uint8Array<ArrayBuffer>>;
}>;

async function publish(documents: readonly CatalogSearchDocument[], targetBytes: number): Promise<Published> {
  const bytes = new Map<string, Uint8Array<ArrayBuffer>>();
  const payloads = new Map<string, Readonly<Record<'orama' | 'legacy', CatalogSearchPayload>>>();
  const shards = await runPromise(buildSearchShards({
    sourceVersion: identity.sourceVersion,
    scope: SCOPE,
    documents,
    targetBytes,
    documentBytes: 1_024 * 1_024,
    maxDepth: 6,
    previous: {},
    policy: partitionedPolicy,
    async writeShard(name, written) {
      payloads.set(name, written);
    },
  }));
  const { manifestPayload, searchRevision } = await runPromise(buildSearchManifest({
    sourceVersion: identity.sourceVersion,
    generatedAt: '2026-12-08T00:00:00.000Z',
    scopes: Object.fromEntries(shards.map(({ name, descriptor }) => [name, descriptor])),
    policy: partitionedPolicy,
  }));
  bytes.set('manifest', utf8.encode(manifestPayload.bytes));
  const leaves = new Map<string, string[]>();
  for (const [name, written] of payloads) {
    bytes.set(`orama/${name}`, utf8.encode(written.orama.bytes));
    bytes.set(`legacy/${name}`, utf8.encode(written.legacy.bytes));
    const decoded = searchDocumentsCodec.decode(JSON.parse(written.legacy.bytes) as unknown);
    leaves.set(name, decoded.data.documents.map(({ key }) => key));
  }
  return { documents, leaves, revision: searchRevision, bytes };
}

type Fault = 'fail' | 'stale';

function providerFor(
  published: Published,
  policy: SearchArtifactPolicy,
  cacheNamespace: 'browser' | 'server',
  faults: ReadonlyMap<string, Fault> = new Map(),
) {
  return getArtifactSearchProvider({
    cacheNamespace,
    identity,
    expectedKeys: published.documents.map(({ key }) => key),
    revision: published.revision,
    policy,
    resources: decodeSearchArtifactResources(identity, policy, async (kind, scope) => {
      const name = kind === 'manifest' ? 'manifest' : `${kind}/${scope}`;
      const fault = faults.get(name);
      if (fault === 'stale') throw new SearchResourceUnavailableError('stale-resource', 'gone');
      if (fault === 'fail') throw new Error('transient');
      return published.bytes.get(name);
    }),
  });
}

function search(provider: ReturnType<typeof providerFor>, query: string): Promise<SearchOutcome<string, 'orama' | 'substring'>> {
  return provider.search(query, new AbortController().signal);
}

const titleArb = fc.array(fc.constantFrom('公孙', '清', '林若', '悠', '玉灵宫', '·', 'ab', 'x7'), { minLength: 1, maxLength: 4 })
  .map((pieces) => pieces.join(''));
const documentsArb = fc.uniqueArray(fc.string({ minLength: 1, maxLength: 6 }), { minLength: 1, maxLength: 8 })
  .chain((keys) => fc.tuple(...keys.map((key) => fc.record({
    key: fc.constant(`lore:${key}`),
    title: titleArb,
    aliases: fc.array(titleArb, { maxLength: 2 }),
    keywords: fc.constant([]),
    content: titleArb,
  }))))
  .map((sources) => canonicalizeCatalogSearchDocuments(sources.map(projectSearchDocument)));
// Small targets split a scope into several shards; large ones keep one leaf.
const targetBytesArb = fc.oneof(fc.integer({ min: 100, max: 700 }), fc.constant(1_000_000));

describe('sharded artifact search', () => {
  it('finds every published document by its exact title through the shard its key hashes to', async () => {
    await fc.assert(
      fc.asyncProperty(documentsArb, targetBytesArb, async (documents, targetBytes) => {
        const published = await publish(documents, targetBytes);
        resetArtifactSearchProvider('server', identity, published.revision);
        resetArtifactSearchProvider('browser', identity, published.revision);

        // The shards partition the scope.
        const leafKeys = [...published.leaves.values()].flat().sort();
        expect(leafKeys).toEqual(documents.map(({ key }) => key).sort());

        const partitioned = providerFor(published, partitionedPolicy, 'server');
        for (const document of documents) {
          const outcome = await search(partitioned, document.title);
          expect(outcome).toMatchObject({ status: 'success', provider: 'orama' });
          if (outcome.status !== 'success') continue;
          const keys = outcome.hits.map(({ key }) => key);
          expect(new Set(keys).size).toBe(keys.length);
          expect(outcome.hits.find(({ key }) => key === document.key)?.matchTier).toBe(0);
        }

        // One leaf answers exactly as the unpartitioned index would, engine scores included.
        if (published.leaves.size === 1) {
          const single = providerFor(published, basePolicy, 'browser');
          for (const document of documents) {
            expect(await search(partitioned, document.title)).toEqual(await search(single, document.title));
          }
        }
      }),
      { numRuns: 40, seed: 20261211 },
    );
  });

  it('reports a failed load by the worst leaf and lets the next caller recover once resources return', async () => {
    const faultArb = fc.option(fc.constantFrom<Fault>('fail', 'stale'), { freq: 2 });
    await fc.assert(
      fc.asyncProperty(
        documentsArb,
        fc.integer({ min: 100, max: 700 }),
        fc.infiniteStream(faultArb),
        faultArb,
        async (documents, targetBytes, faultStream, manifestFault) => {
          const published = await publish(documents, targetBytes);
          resetArtifactSearchProvider('server', identity, published.revision);
          const faults = new Map<string, Fault>();
          if (manifestFault !== null) faults.set('manifest', manifestFault);
          const leafFaults = [...published.leaves.keys()].map((name) => {
            const orama = faultStream.next().value as Fault | null;
            const legacy = faultStream.next().value as Fault | null;
            if (orama !== null) faults.set(`orama/${name}`, orama);
            if (legacy !== null) faults.set(`legacy/${name}`, legacy);
            // A stale engine resource answers at once; a failed one falls back to the documents.
            if (orama === 'stale') return 'stale';
            if (orama === null) return 'orama';
            return legacy ?? 'substring';
          });
          // Without the manifest no leaf loads; otherwise any stale leaf expires the catalog.
          const worst = manifestFault ?? (leafFaults.includes('stale') ? 'stale' : leafFaults.includes('fail') ? 'fail' : null);
          const expected = worst === 'stale'
            ? { status: 'unavailable', reason: 'stale-resource' }
            : worst === 'fail'
              ? { status: 'unavailable', reason: 'provider-failed' }
              : { status: 'success', provider: leafFaults.includes('substring') ? 'substring' : 'orama' };

          const failing = providerFor(published, partitionedPolicy, 'server', faults);
          expect(await search(failing, documents[0]!.title)).toMatchObject(expected);

          // A stale catalog stays stale until the page loads a new revision.
          if ([...faults.values()].includes('stale')) return;
          const recovered = providerFor(published, partitionedPolicy, 'server');
          for (const document of documents) {
            const outcome = await search(recovered, document.title);
            expect(outcome.status).toBe('success');
            if (expected.status === 'unavailable') expect(outcome).toMatchObject({ provider: 'orama' });
            if (outcome.status !== 'success') continue;
            expect(outcome.hits.find(({ key }) => key === document.key)?.matchTier).toBe(0);
          }
        },
      ),
      { numRuns: 40, seed: 20261212 },
    );
  });
});
