import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';

import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import {
  createRegistrySnapshotProtectedSignatureBytesV1,
  encodeRegistryCanonicalJson,
  identifyRegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import { registrySnapshotDescriptorWireSchemaV1 } from '@daoyuan/domain/registry/authority';
import {
  buildRegistryCurrentBlobPathname,
  type WorkshopBlobReadStorePort,
} from '@daoyuan/blob/workshop';
import { readWorkshopFailurePhase } from '@daoyuan/workshop-observability/server/failure-phase';

import {
  createWorkshopMaterializedRegistryRuntime,
  type WorkshopMaterializedRegistryConfiguration,
  type WorkshopMaterializedRegistryFetch,
} from './read-runtime';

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
  const keyPair = await nativeSubtleForTest().generateKey(
    { name: 'Ed25519' },
    true,
    ['sign', 'verify'],
  );
  if (!('privateKey' in keyPair)) throw new TypeError('Expected Ed25519 key pair');
  const rawPublicKey = new Uint8Array(await nativeSubtleForTest().exportKey(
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
  const signature = new Uint8Array(await nativeSubtleForTest().sign(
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

function configuration(rawPublicKey: Uint8Array): WorkshopMaterializedRegistryConfiguration {
  return {
    trustDomain: 'preview',
    publicOrigin: publicBlobOrigin,
    keys: [{ keyId, rawPublicKey }],
  };
}

const unexpectedFetch: WorkshopMaterializedRegistryFetch = async (url) => {
  throw new Error(`unexpected Registry request: ${url}`);
};

function unexpectedCurrentPointerStore(): WorkshopBlobReadStorePort<'private'> {
  throw new Error('unexpected current pointer read');
}

/** The virtual clock the immutable-object deadlines run on. */
let clock: TestRunner;
beforeEach(() => { clock = makeTestRunner(); });
afterEach(async () => { await clock.dispose(); });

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
      configuration: configuration(chain.rawPublicKey),
      fetch: fetchImplementation,
      currentPointerStore: () => pointerStore,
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

  it('rejects a declared current object larger than the descriptor budget', async () => {
    const chain = await signedChain();
    const fetchImplementation = vi.fn<WorkshopMaterializedRegistryFetch>();
    const runtime = createWorkshopMaterializedRegistryRuntime({
      configuration: configuration(chain.rawPublicKey),
      fetch: fetchImplementation,
      currentPointerStore: () => currentPointerStore(chain.descriptorBytes, 65 * 1_024),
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
      configuration: configuration(chain.rawPublicKey),
      fetch: unexpectedFetch,
      currentPointerStore: () => ({ access: 'private', get: async () => null }),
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
      configuration: configuration(chain.rawPublicKey),
      fetch: fetchImplementation,
      currentPointerStore: unexpectedCurrentPointerStore,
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
      configuration: configuration(chain.rawPublicKey),
      fetch: async () => response(bytes, 5, { 'content-encoding': 'br' }),
      currentPointerStore: unexpectedCurrentPointerStore,
    });

    await expect(runtime.fetchReleaseDocumentBytes(documentUrl, {
      cache: 'force-cache',
      expectedByteLength: bytes.byteLength,
    })).resolves.toEqual(bytes);
  });

  it('stops reading an Index as soon as its chunks exceed the signed length', async () => {
    const chain = await signedChain();
    const cancel = vi.fn();
    const runtime = createWorkshopMaterializedRegistryRuntime({
      configuration: configuration(chain.rawPublicKey),
      currentPointerStore: () => currentPointerStore(chain.descriptorBytes),
      fetch: async () => new Response(new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(chain.indexBytes);
          controller.enqueue(Uint8Array.of(0));
        },
        cancel,
      })),
    });
    await expect(runtime.loadSnapshot()).rejects.toMatchObject({
      cause: { code: 'WORKSHOP_REGISTRY_OBJECT_INVALID' },
    });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('aborts an immutable fetch that does not produce response headers by its total deadline', async () => {
    const chain = await signedChain();
    let requestSignal: AbortSignal | undefined;
    const runtime = createWorkshopMaterializedRegistryRuntime({
      configuration: configuration(chain.rawPublicKey),
      currentPointerStore: () => currentPointerStore(chain.descriptorBytes),
      immutableObjectTimeoutMs: 5,
      runner: clock.runner,
      fetch: async (_url, init) => {
        requestSignal = init.signal;
        return new Promise<Response>(() => undefined);
      },
    });

    const loading = runtime.loadSnapshot().catch((caught: unknown) => caught);
    await clock.advance(await clock.nextWakeUp());
    const error = await loading;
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
      configuration: configuration(chain.rawPublicKey),
      currentPointerStore: () => currentPointerStore(chain.descriptorBytes),
      immutableObjectTimeoutMs: 5,
      runner: clock.runner,
      fetch: async (_url, init) => {
        requestSignal = init.signal;
        return new Response(stalledBody, {
          headers: { 'content-length': String(chain.indexBytes.byteLength) },
        });
      },
    });

    const loading = runtime.loadSnapshot().catch((caught: unknown) => caught);
    await clock.advance(await clock.nextWakeUp());
    const error = await loading;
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
      configuration: configuration(chain.rawPublicKey),
      currentPointerStore: () => currentPointerStore(chain.descriptorBytes),
      immutableObjectTimeoutMs: 5,
      runner: clock.runner,
      fetch: async () => new Response(stalledBody, {
        headers: { 'content-length': String(chain.indexBytes.byteLength) },
      }),
    });

    const loading = expect(runtime.loadSnapshot()).rejects.toMatchObject({
      code: 'MATERIALIZED_REGISTRY_READ_FAILED',
    });
    await clock.advance(await clock.nextWakeUp());
    await loading;
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('does not await a stalled non-success response cancellation', async () => {
    const chain = await signedChain();
    const cancel = vi.fn(() => new Promise<void>(() => undefined));
    const stalledBody = new ReadableStream<Uint8Array>({
      cancel,
    });
    const runtime = createWorkshopMaterializedRegistryRuntime({
      configuration: configuration(chain.rawPublicKey),
      currentPointerStore: () => currentPointerStore(chain.descriptorBytes),
      immutableObjectTimeoutMs: 5,
      runner: clock.runner,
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
      configuration: configuration(chain.rawPublicKey),
      currentPointerStore: () => currentPointerStore(chain.descriptorBytes),
      immutableObjectTimeoutMs: 5,
      runner: clock.runner,
      fetch: async (_url, init) => {
        requestSignal = init.signal;
        return response(chain.indexBytes);
      },
    });

    await expect(runtime.loadSnapshot()).resolves.toMatchObject({
      descriptor: { generation: '1' },
    });
    await clock.advance(10);
    expect(requestSignal?.aborted).toBe(false);
  });
});
