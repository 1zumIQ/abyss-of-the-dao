import { describe, expect, it } from 'vitest';

import { buildReviewedCardManifestEnvelope } from './generate-published-manifests';

describe('published CardManifest source bindings', () => {
  it('keeps reviewed source-backed entries bound to canonical source and observable hashes', () => {
    const manifest = buildReviewedCardManifestEnvelope('5.3.0').data;
    const sourceEntries = manifest.entries.filter(
      (entry) => entry.provenance === 'source-backed',
    );

    expect(sourceEntries).not.toHaveLength(0);
    expect(sourceEntries.every(({ sourceBinding }) => (
      sourceBinding.contentHash.startsWith('sha256:')
      && sourceBinding.tavernObservableHash?.startsWith('sha256:')
    ))).toBe(true);
  });
});
