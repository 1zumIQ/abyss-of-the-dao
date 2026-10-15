import { describe, expect, it } from 'vitest';

import {
  CARD_MANIFEST_SCHEMA_VERSION,
  cardManifestCodec,
} from '@daoyuan/catalog-data/workshop-card-manifests/definition';
import { V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE } from './testing/v52-partial-manifest.fixture';

describe('CardManifest current envelope', () => {
  it('writes only the current v1 and fails closed on additions or other versions', () => {
    const decoded = cardManifestCodec.decode(V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE);

    expect(decoded.schemaVersion).toBe(CARD_MANIFEST_SCHEMA_VERSION);
    expect(decoded.data.coreVersion).toBe('5.2.0');
    expect(cardManifestCodec.encode(decoded.data)).toEqual(decoded);
    expect(cardManifestCodec.safeDecode({
      ...V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE,
      extension: true,
    }).success).toBe(false);
    expect(cardManifestCodec.safeDecode({
      ...V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE,
      data: { ...V52_PARTIAL_CARD_MANIFEST_TEST_FIXTURE.data, extension: true },
    }).success).toBe(false);
    expect(cardManifestCodec.safeDecode({
      schemaVersion: CARD_MANIFEST_SCHEMA_VERSION + 1,
      data: decoded.data,
    }).success).toBe(false);
  });
});
