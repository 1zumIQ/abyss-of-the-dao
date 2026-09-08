import { describe, expect, it } from 'vitest';

import { cardManifestCodec } from '@daoyuan/catalog-data/workshop-card-manifests/definition';
import {
  canonicalizeCardManifest,
  computeCardManifestHash,
} from '@daoyuan/catalog-data/workshop-card-manifests/definition';
import { canonicalizeJson } from '@daoyuan/catalog-data/workshop-card-manifests/definition';
import { V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE } from './testing/v52-partial-manifest.fixture';

describe('CardManifest content hash', () => {
  it('uses the RFC 8785 canonical current envelope as hash input', async () => {
    const canonical = canonicalizeCardManifest(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE);
    const hash = await computeCardManifestHash(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE);

    expect(canonical.startsWith('{"data":')).toBe(true);
    expect(canonical.endsWith(',"schemaVersion":1}')).toBe(true);
    expect(hash).toMatch(/^sha256:[0-9a-f]{64}$/);
    await expect(computeCardManifestHash(JSON.parse(canonical) as unknown)).resolves.toBe(hash);
  });

  it('changes when reviewed manifest content changes', async () => {
    const originalHash = await computeCardManifestHash(
      V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE,
    );
    const changed = cardManifestCodec.encode({
      ...V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data,
      components: V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data.components.map((component) => (
        component.id === 'daoyuan.桃花灼灼'
          ? { ...component, description: 'changed' }
          : component
      )),
    });

    await expect(computeCardManifestHash(changed)).resolves.not.toBe(originalHash);
  });

  it('rejects unpaired Unicode surrogates before JCS hashing', () => {
    expect(canonicalizeJson({ emoji: '😀' })).toBe('{"emoji":"😀"}');
    expect(() => canonicalizeJson({ content: 'bad\uD800' })).toThrow(
      'unpaired Unicode surrogate',
    );
    expect(() => canonicalizeJson({ ['bad\uDC00']: true })).toThrow(
      'unpaired Unicode surrogate in a key',
    );
  });
});
