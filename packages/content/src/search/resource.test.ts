import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { CATALOG_SEARCH_LIMITS } from './contracts';
import { decodeCatalogSearchManifestResource } from './resource';

const revision = `sha256:${'a'.repeat(64)}` as const;

describe('Catalog search resource diagnostics', () => {
  it('retains the existing byte count and budget when a resource is oversized', async () => {
    const bytes = new Uint8Array(CATALOG_SEARCH_LIMITS.manifestBytes + 1);
    await expect(decodeCatalogSearchManifestResource('v52', revision, bytes)).rejects.toMatchObject({
      message: 'Catalog search resource exceeds its server budget',
      resourceBytes: bytes.byteLength,
      resourceByteLimit: CATALOG_SEARCH_LIMITS.manifestBytes,
    });
  });

  it.each([
    { source: '{', cause: SyntaxError },
    { source: '{}', cause: z.ZodError },
  ])('keeps the cause and size when decoding $source fails', async ({ source, cause }) => {
    const bytes = new TextEncoder().encode(source);
    const error: unknown = await decodeCatalogSearchManifestResource('v52', revision, bytes).catch((failure: unknown) => failure);
    expect(error).toMatchObject({ resourceBytes: bytes.byteLength, cause: expect.any(cause) });
    expect(error).not.toHaveProperty('bytes');
    expect(error).not.toHaveProperty('value');
  });
});
