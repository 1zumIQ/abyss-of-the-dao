import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import { CARD_MANIFEST_SCHEMA_VERSION, cardManifestCodec } from './contracts';

describe('CardManifest frozen-byte conformance', () => {
  it('reads the shipped single-version v1 envelope bytes', () => {
    // Frozen bytes of the shipped v1 writer; the manifest carries the required
    // daoyuan.core component and no managed entries
    // (schema-evolution.md §7.2).
    const frozenV1EnvelopeBytes = '{"schemaVersion":1,"data":{"coreVersion":"5.2.0","source":{"catalogVersion":"v52","formalName":"《道渊》v5.2","aliases":[],"contentHash":"sha256:0122ff47543ad0ce9cfb9c098a269a286399a287811f9543266462edb04b7066"},"components":[{"id":"daoyuan.core","displayName":"daoyuan.core","description":"","required":true,"memberEntryIds":[],"dependencies":{},"conflicts":{}}],"entries":[]}}';
    const decoded = decodeFrozenBytes(cardManifestCodec, frozenV1EnvelopeBytes);

    expect(decoded.schemaVersion).toBe(CARD_MANIFEST_SCHEMA_VERSION);
    expect(decoded.data.coreVersion).toBe('5.2.0');
    expect(decoded.data.source).toEqual({
      catalogVersion: 'v52',
      formalName: '《道渊》v5.2',
      aliases: [],
      contentHash: 'sha256:0122ff47543ad0ce9cfb9c098a269a286399a287811f9543266462edb04b7066',
    });
    expect(decoded.data.components).toEqual([{
      id: 'daoyuan.core',
      displayName: 'daoyuan.core',
      description: '',
      required: true,
      memberEntryIds: [],
      dependencies: {},
      conflicts: {},
    }]);
    expect(decoded.data.entries).toEqual([]);
  });
});
