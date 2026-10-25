import { describe, expect, it, vi } from 'vitest';

import {
  createRegistrySnapshotProtectedSignatureBytesV1,
  registrySnapshotDescriptorWireSchemaV1,
  encodeRegistryCanonicalJson,
  identifyRegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import {
  buildRegistryCurrentBlobPathname,
  type WorkshopBlobReadStorePort,
} from '@daoyuan/blob/workshop';
import { readWorkshopFailurePhase } from '@daoyuan/workshop-observability/server/failure-phase';

import {
  createWorkshopMaterializedRegistryRuntime,
  type WorkshopMaterializedRegistryFetch,
} from './runtime';

const publicBlobOrigin = 'https://workshop-content.example';
const contentBaseUrl = `${publicBlobOrigin}/`;
const keyId = 'preview-registry-v1';

function base64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64url');
}

function response(
  bytes: Uint8Array,
  declaredByteLength = bytes.byteLength,
  headers: Readonly<Record<string, string>> = {},
): Response {
  return new Response(Uint8Array.from(bytes).buffer, {
    headers: { 'content-length': String(declaredByteLength), ...headers },
  });
}

function currentPointerStore(
  bytes: Uint8Array,
  declaredByteLength = bytes.byteLength,
): WorkshopBlobReadStorePort<'private'> {
  return {
    access: 'private',
    get: vi.fn<WorkshopBlobReadStorePort<'private'>['get']>(async (pathname) => ({
      stream: new Response(Uint8Array.from(bytes)).body!,
      metadata: {
        pathname,
        url: 'https://private-provider.example/current.json',
        contentType: 'application/json',
        contentDisposition: 'inline',
        cacheControl: 'private, no-store',
        etag: '"current"',
        size: declaredByteLength,
        uploadedAt: new Date('2026-07-20T00:00:00.000Z'),
      },
    })),
  };
}

async function signedChain() {
  const keyPair = await globalThis.crypto.subtle.generateKey(
    { name: 'Ed25519' },
    true,
    ['sign', 'verify'],
  );
  if (!('privateKey' in keyPair)) throw new TypeError('Expected Ed25519 key pair');
  const rawPublicKey = new Uint8Array(await globalThis.crypto.subtle.exportKey(
    'raw',
    keyPair.publicKey,
  ));
  const index = { schemaVersion: 1, cardManifests: [], packages: [] } as const;
  const indexIdentity = await identifyRegistryIndex(index);
  const unsigned = {
    schemaVersion: 1,
    trustDomain: 'preview',
    generation: '1',
    createdAt: '2020-01-01T00:00:00.000Z',
    expiresAt: '2020-01-08T00:00:00.000Z',
    contentBaseUrl,
    indexPath: `workshop-static/registry/v1/indexes/${indexIdentity.sha256}.json`,
    indexSha256: indexIdentity.sha256,
    indexByteLength: indexIdentity.byteLength,
    signature: {
      algorithm: 'Ed25519',
      keyId,
      value: 'A'.repeat(86),
    },
  } as const;
  const signature = new Uint8Array(await globalThis.crypto.subtle.sign(
    { name: 'Ed25519' },
    keyPair.privateKey,
    Uint8Array.from(
      createRegistrySnapshotProtectedSignatureBytesV1(unsigned).bytes,
    ).buffer,
  ));
  const descriptor = {
    ...unsigned,
    signature: { ...unsigned.signature, value: base64Url(signature) },
  };
  return {
    rawPublicKey,
    descriptorBytes: encodeRegistryCanonicalJson(
      registrySnapshotDescriptorWireSchemaV1,
      descriptor,
    ).bytes,
    indexBytes: indexIdentity.bytes,
    indexUrl: `${contentBaseUrl}${unsigned.indexPath}`,
  } as const;
}

function environment(rawPublicKey: Uint8Array) {
  return {
    DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: publicBlobOrigin,
    DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY: JSON.stringify({
      schemaVersion: 1,
      data: {
        trustDomain: 'preview',
        keys: {
          [keyId]: {
            algorithm: 'Ed25519',
            format: 'raw',
            encoding: 'base64url',
            value: base64Url(rawPublicKey),
          },
        },
      },
    }),
    DAOYUAN_ENVIRONMENT: 'development',
  } as const;
}

describe('Workshop materialized Registry SSR runtime', () => {
  it('composes a signed current-to-Index read with bounded cache semantics', async () => {
    const chain = await signedChain();
    const pointerStore = currentPointerStore(chain.descriptorBytes);
    const fetchImplementation = vi.fn<WorkshopMaterializedRegistryFetch>(
      async (url) => {
        if (url === chain.indexUrl) return response(chain.indexBytes);
        return new Response(null, { status: 404 });
      },
    );
    const runtime = createWorkshopMaterializedRegistryRuntime({
      environment: environment(chain.rawPublicKey),
      fetch: fetchImplementation,
      currentPointerStore: pointerStore,
    });

    await expect(runtime.loadSnapshot()).resolves.toMatchObject({
      descriptor: { trustDomain: 'preview', contentBaseUrl },
      index: { packages: [] },
    });
    expect(pointerStore.get).toHaveBeenCalledWith(
      buildRegistryCurrentBlobPathname(),
      { bodyTimeoutMs: 30_000 },
    );
    expect(fetchImplementation).toHaveBeenCalledOnce();
    expect(fetchImplementation).toHaveBeenCalledWith(
      chain.indexUrl,
      expect.objectContaining({
        cache: 'force-cache',
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it('does not route the private current pointer through PUBLIC_SITE_ORIGIN', async () => {
    const chain = await signedChain();
    const fetchImplementation = vi.fn<WorkshopMaterializedRegistryFetch>(async (url) => {
      if (url === chain.indexUrl) return response(chain.indexBytes);
      throw new Error(`unexpected public request: ${url}`);
    });
    const runtime = createWorkshopMaterializedRegistryRuntime({
      environment: {
        ...environment(chain.rawPublicKey),
        PUBLIC_SITE_ORIGIN: 'https://deployment-protected.example',
      },
      fetch: fetchImplementation,
      currentPointerStore: currentPointerStore(chain.descriptorBytes),
    });

    await expect(runtime.loadSnapshot()).resolves.toMatchObject({
      descriptor: { generation: '1' },
    });
    expect(fetchImplementation).toHaveBeenCalledOnce();
    expect(fetchImplementation).toHaveBeenCalledWith(
      chain.indexUrl,
      expect.objectContaining({
        cache: 'force-cache',
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it('rejects a declared current object larger than the descriptor budget', async () => {
    const chain = await signedChain();
    const fetchImplementation = vi.fn<WorkshopMaterializedRegistryFetch>();
    const runtime = createWorkshopMaterializedRegistryRuntime({
      environment: environment(chain.rawPublicKey),
      fetch: fetchImplementation,
      currentPointerStore: currentPointerStore(chain.descriptorBytes, 65 * 1_024),
    });

    const error = await runtime.loadSnapshot().catch((caught: unknown) => caught);
    expect(error).toMatchObject({
      code: 'MATERIALIZED_REGISTRY_READ_FAILED',
    });
    expect(readWorkshopFailurePhase(error)).toMatchObject({
      phase: 'registry_current_body_read',
      code: 'WORKSHOP_BLOB_READ_LIMIT_EXCEEDED',
    });
    expect(fetchImplementation).not.toHaveBeenCalled();
  });

  it('identifies an unavailable private current pointer without exposing its locator', async () => {
    const chain = await signedChain();
    const runtime = createWorkshopMaterializedRegistryRuntime({
      environment: environment(chain.rawPublicKey),
      currentPointerStore: { access: 'private', get: async () => null },
    });

    const error = await runtime.loadSnapshot().catch((caught: unknown) => caught);
    expect(error).toMatchObject({
      code: 'MATERIALIZED_REGISTRY_READ_FAILED',
      cause: { code: 'WORKSHOP_REGISTRY_CURRENT_UNAVAILABLE' },
    });
    expect(readWorkshopFailurePhase(error)).toMatchObject({
      phase: 'registry_current_read',
      classification: 'provider_response',
      code: 'WORKSHOP_REGISTRY_CURRENT_UNAVAILABLE',
    });
  });

  it('allows only immutable ReleaseDocument locators with exact response length', async () => {
    const chain = await signedChain();
    const bytes = new TextEncoder().encode('{}');
    const documentUrl = `${contentBaseUrl}`
      + 'packages/018f0000-0000-7000-8000-000000000001/'
      + 'releases/1.0.0/release-document.json';
    const fetchImplementation = vi.fn<WorkshopMaterializedRegistryFetch>(
      async () => response(bytes),
    );
    const runtime = createWorkshopMaterializedRegistryRuntime({
      environment: environment(chain.rawPublicKey),
      fetch: fetchImplementation,
    });

    await expect(runtime.fetchReleaseDocumentBytes(documentUrl, {
      cache: 'force-cache',
      expectedByteLength: bytes.byteLength,
    })).resolves.toEqual(bytes);
    expect(fetchImplementation).toHaveBeenCalledWith(
      documentUrl,
      expect.objectContaining({
        cache: 'force-cache',
        signal: expect.any(AbortSignal),
      }),
    );
    const mismatch = await runtime.fetchReleaseDocumentBytes(documentUrl, {
      cache: 'force-cache',
      expectedByteLength: bytes.byteLength + 1,
    }).catch((error: unknown) => error);
    expect(mismatch).toBeInstanceOf(TypeError);
    expect(readWorkshopFailurePhase(mismatch)).toMatchObject({
      classification: 'integrity',
      code: 'WORKSHOP_REGISTRY_OBJECT_INVALID',
    });
    await expect(runtime.fetchReleaseDocumentBytes(
      'https://attacker.example/release-document.json',
      { cache: 'force-cache', expectedByteLength: bytes.byteLength },
    )).rejects.toThrow(TypeError);
  });

  it('checks decoded immutable bytes when transport compression changes Content-Length', async () => {
    const chain = await signedChain();
    const bytes = new TextEncoder().encode('{"schemaVersion":1}');
    const documentUrl = `${contentBaseUrl}`
      + 'packages/018f0000-0000-7000-8000-000000000001/'
      + 'releases/1.0.0/release-document.json';
    const runtime = createWorkshopMaterializedRegistryRuntime({
      environment: environment(chain.rawPublicKey),
      fetch: async () => response(bytes, 5, { 'content-encoding': 'br' }),
    });

    await expect(runtime.fetchReleaseDocumentBytes(documentUrl, {
      cache: 'force-cache',
      expectedByteLength: bytes.byteLength,
    })).resolves.toEqual(bytes);
  });

  it('aborts an immutable fetch that does not produce response headers by its total deadline', async () => {
    const chain = await signedChain();
    let requestSignal: AbortSignal | undefined;
    const runtime = createWorkshopMaterializedRegistryRuntime({
      environment: environment(chain.rawPublicKey),
      currentPointerStore: currentPointerStore(chain.descriptorBytes),
      immutableObjectTimeoutMs: 5,
      fetch: async (_url, init) => {
        requestSignal = init.signal;
        return new Promise<Response>(() => undefined);
      },
    });

    const error = await runtime.loadSnapshot().catch((caught: unknown) => caught);
    expect(error).toMatchObject({
      code: 'MATERIALIZED_REGISTRY_READ_FAILED',
    });
    expect(readWorkshopFailurePhase(error)).toMatchObject({
      phase: 'registry_index_read',
      classification: 'network_timeout',
      code: 'WORKSHOP_REGISTRY_OBJECT_TIMEOUT',
    });
    expect(requestSignal?.aborted).toBe(true);
  });

  it('cancels a stalled immutable response body when the total deadline expires', async () => {
    const chain = await signedChain();
    const cancel = vi.fn();
    let requestSignal: AbortSignal | undefined;
    const stalledBody = new ReadableStream<Uint8Array>({
      cancel,
    });
    const runtime = createWorkshopMaterializedRegistryRuntime({
      environment: environment(chain.rawPublicKey),
      currentPointerStore: currentPointerStore(chain.descriptorBytes),
      immutableObjectTimeoutMs: 5,
      fetch: async (_url, init) => {
        requestSignal = init.signal;
        return new Response(stalledBody, {
          headers: { 'content-length': String(chain.indexBytes.byteLength) },
        });
      },
    });

    const error = await runtime.loadSnapshot().catch((caught: unknown) => caught);
    expect(error).toMatchObject({
      code: 'MATERIALIZED_REGISTRY_READ_FAILED',
    });
    expect(readWorkshopFailurePhase(error)).toMatchObject({
      phase: 'registry_index_read',
      classification: 'network_timeout',
      code: 'WORKSHOP_REGISTRY_OBJECT_TIMEOUT',
    });
    expect(requestSignal?.aborted).toBe(true);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('does not let a stalled stream cancellation extend the total deadline', async () => {
    const chain = await signedChain();
    const cancel = vi.fn(() => new Promise<void>(() => undefined));
    const stalledBody = new ReadableStream<Uint8Array>({
      cancel,
    });
    const runtime = createWorkshopMaterializedRegistryRuntime({
      environment: environment(chain.rawPublicKey),
      currentPointerStore: currentPointerStore(chain.descriptorBytes),
      immutableObjectTimeoutMs: 5,
      fetch: async () => new Response(stalledBody, {
        headers: { 'content-length': String(chain.indexBytes.byteLength) },
      }),
    });

    await expect(runtime.loadSnapshot()).rejects.toMatchObject({
      code: 'MATERIALIZED_REGISTRY_READ_FAILED',
    });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('does not await a stalled non-success response cancellation', async () => {
    const chain = await signedChain();
    const cancel = vi.fn(() => new Promise<void>(() => undefined));
    const stalledBody = new ReadableStream<Uint8Array>({
      cancel,
    });
    const runtime = createWorkshopMaterializedRegistryRuntime({
      environment: environment(chain.rawPublicKey),
      currentPointerStore: currentPointerStore(chain.descriptorBytes),
      immutableObjectTimeoutMs: 5,
      fetch: async () => new Response(stalledBody, { status: 503 }),
    });

    const error = await runtime.loadSnapshot().catch((caught: unknown) => caught);
    expect(error).toMatchObject({
      code: 'MATERIALIZED_REGISTRY_READ_FAILED',
      cause: { status: 503 },
    });
    expect(readWorkshopFailurePhase(error)).toMatchObject({
      phase: 'registry_index_read',
      classification: 'provider_response',
      code: 'WORKSHOP_REGISTRY_OBJECT_UNAVAILABLE',
    });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('clears the immutable-object deadline after a successful body read', async () => {
    const chain = await signedChain();
    let requestSignal: AbortSignal | undefined;
    const runtime = createWorkshopMaterializedRegistryRuntime({
      environment: environment(chain.rawPublicKey),
      currentPointerStore: currentPointerStore(chain.descriptorBytes),
      immutableObjectTimeoutMs: 5,
      fetch: async (_url, init) => {
        requestSignal = init.signal;
        return response(chain.indexBytes);
      },
    });

    await expect(runtime.loadSnapshot()).resolves.toMatchObject({
      descriptor: { generation: '1' },
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(requestSignal?.aborted).toBe(false);
  });
});
