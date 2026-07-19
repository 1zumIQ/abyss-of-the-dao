import { describe, expect, it } from '@jest/globals';

import { workshopRegistryArtifactResponseMetadataSchemaV1 } from './contracts';

describe('Workshop Registry transport contracts', () => {
  it('accepts only canonical artifact response metadata', () => {
    const metadata = {
      sha256: 'c'.repeat(64),
      byteLength: 4_096,
    };

    expect(workshopRegistryArtifactResponseMetadataSchemaV1.parse(metadata))
      .toEqual(metadata);
    expect(workshopRegistryArtifactResponseMetadataSchemaV1.safeParse({
      ...metadata,
      sha256: 'C'.repeat(64),
    }).success).toBe(false);
    expect(workshopRegistryArtifactResponseMetadataSchemaV1.safeParse({
      ...metadata,
      byteLength: 0,
    }).success).toBe(false);
    expect(workshopRegistryArtifactResponseMetadataSchemaV1.safeParse({
      ...metadata,
      internalPathname: 'private/artifact.dymod',
    }).success).toBe(false);
  });
});
