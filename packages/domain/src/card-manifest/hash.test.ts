import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { cardManifestCodec } from '@daoyuan/domain/card-manifest';
import {
  canonicalizeCardManifest,
  computeCardManifestHash,
} from '@daoyuan/domain/card-manifest';
import { V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE } from './testing/v52-partial-manifest.fixture';

afterEach(() => { vi.unstubAllGlobals(); });

describe('CardManifest content hash', () => {
  it('keeps the same identity without native SubtleCrypto', async () => {
    const native = await computeCardManifestHash(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE);
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
    await expect(computeCardManifestHash(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE)).resolves.toBe(native);
  });

  it('uses the RFC 8785 canonical current envelope as hash input', async () => {
    const canonical = canonicalizeCardManifest(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE);
    const hash = await computeCardManifestHash(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE);

    expect(JSON.parse(canonical)).toEqual(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE);
    expect(hash).toBe(`sha256:${createHash('sha256').update(canonical, 'utf8').digest('hex')}`);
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

});
