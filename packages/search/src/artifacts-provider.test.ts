import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { decodeSearchArtifactResources, getArtifactSearchProvider } from '@daoyuan/search/artifacts-provider';
import { buildSearchManifest, buildSearchScopeArtifacts } from '@daoyuan/search/build';
import { searchDocumentsCodec, searchManifestCodec, validateSearchDocumentClosure } from '@daoyuan/search/contracts';
import { projectSearchDocument } from '@daoyuan/search/document';
import type { SearchArtifactPolicy } from '@daoyuan/search/resource';
import { runPromise } from '@daoyuan/effect-kit/run';

const policy: SearchArtifactPolicy = {
  manifest: searchManifestCodec,
  documents: searchDocumentsCodec,
  validateDocumentKeys: (_scope, documents, keys) => validateSearchDocumentClosure(documents, keys),
};
const identity = { sourceVersion: 'snapshot', scope: 'lore' };
const utf8 = new TextEncoder();

describe('artifact search over a snapshot that is not an index', () => {
  it.each(['null', '[]', '{}'])('answers from the documents when the manifest binds %s', async (snapshot) => {
    const document = projectSearchDocument({ key: 'lore:1', title: '玉灵宫', aliases: [], keywords: [], content: '宗门' });
    const { descriptor, legacy } = await runPromise(
      buildSearchScopeArtifacts(identity.sourceVersion, identity.scope, [document], policy),
    );
    const { manifestPayload, searchRevision } = await runPromise(buildSearchManifest({
      sourceVersion: identity.sourceVersion,
      generatedAt: '2026-12-08T00:00:00.000Z',
      scopes: {
        [identity.scope]: {
          ...descriptor,
          artifacts: {
            ...descriptor.artifacts,
            orama: { sha256: `sha256:${createHash('sha256').update(snapshot).digest('hex')}` },
          },
        },
      },
      policy,
    }));
    const text = { manifest: manifestPayload.bytes, orama: snapshot, legacy: legacy.bytes };
    const degraded: unknown[] = [];
    const provider = getArtifactSearchProvider({
      cacheNamespace: 'server',
      identity,
      expectedKeys: [document.key],
      revision: searchRevision,
      policy,
      resources: decodeSearchArtifactResources(identity, policy, async (kind) => utf8.encode(text[kind])),
      onDegrade: (error) => degraded.push(error),
    });

    await expect(provider.search('玉灵宫', new AbortController().signal)).resolves.toMatchObject({
      status: 'success', provider: 'substring', hits: [{ key: document.key }],
    });
    expect(degraded).toHaveLength(1);
  });
});
