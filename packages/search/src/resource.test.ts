import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { CATALOG_SEARCH_LIMITS, searchDocumentsCodec, searchManifestCodec, validateSearchDocumentClosure } from '@daoyuan/search/contracts';
import { decodeCatalogSearchManifestResource, hashSearchResourceBytes } from '@daoyuan/search/resource';
import { runPromise } from '@daoyuan/effect-kit/run';

const policy = { manifest: searchManifestCodec, documents: searchDocumentsCodec, validateDocumentKeys: (_scope: string, documents: readonly { key: string }[], keys: ReadonlySet<string>) => validateSearchDocumentClosure(documents, keys) };

const revision = `sha256:${'a'.repeat(64)}` as const;

afterEach(() => { vi.unstubAllGlobals(); });

describe('Catalog search resource identity', () => {
  it('keeps the same revision without native SubtleCrypto', async () => {
    const bytes = new TextEncoder().encode('道渊');
    const native = await runPromise(hashSearchResourceBytes(bytes));
    expect(native).toBe(`sha256:${createHash('sha256').update(bytes).digest('hex')}`);
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
    await expect(runPromise(hashSearchResourceBytes(bytes))).resolves.toBe(native);
  });
});

describe('Catalog search resource diagnostics', () => {
  it('retains the existing byte count and budget when a resource is oversized', async () => {
    const bytes = new Uint8Array(CATALOG_SEARCH_LIMITS.manifestBytes + 1);
    await expect(runPromise(decodeCatalogSearchManifestResource('v52', revision, bytes, policy))).rejects.toMatchObject({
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
    const error: unknown = await runPromise(decodeCatalogSearchManifestResource('v52', revision, bytes, policy)).catch((failure: unknown) => failure);
    expect(error).toMatchObject({ resourceBytes: bytes.byteLength, cause: expect.any(cause) });
    expect(error).not.toHaveProperty('bytes');
    expect(error).not.toHaveProperty('value');
  });
});
