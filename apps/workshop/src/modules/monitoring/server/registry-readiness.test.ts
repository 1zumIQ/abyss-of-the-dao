import { describe, expect, it, vi } from 'vitest';
import { serializeFailure } from '@daoyuan/monitoring/failure-phase';

import {
  createRegistrySnapshotProtectedSignatureBytesV1,
  registrySnapshotDescriptorWireSchemaV1,
  type RegistrySnapshotDescriptorWireV1,
} from '@/modules/registry/domain/snapshot-descriptor';
import type {
  WorkshopBlobMetadata,
  WorkshopBlobRead,
  WorkshopRegistryReadinessBlobPort,
} from '@/platform/blob';

import {
  probeWorkshopRegistryReadiness,
} from './registry-readiness';
import type {
  WorkshopRegistryReadinessDatabasePort,
  WorkshopRegistryReadinessDurableState,
} from './registry-readiness-database';

const publicOrigin = 'https://workshop-content.example';
const contentBaseUrl = `${publicOrigin}/`;
const keyId = 'preview-registry-v1';
const observedAtEpochMilliseconds = Date.parse('2026-07-24T00:00:00.000Z');

function base64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64url');
}

function sha256Hex(bytes: Uint8Array): Promise<string> {
  return globalThis.crypto.subtle.digest(
    'SHA-256',
    Uint8Array.from(bytes).buffer,
  ).then((digest) => Buffer.from(digest).toString('hex'));
}

function canonicalDescriptorBytes(
  descriptor: RegistrySnapshotDescriptorWireV1,
): Uint8Array {
  return new TextEncoder().encode(JSON.stringify({
    contentBaseUrl: descriptor.contentBaseUrl,
    createdAt: descriptor.createdAt,
    expiresAt: descriptor.expiresAt,
    generation: descriptor.generation,
    indexByteLength: descriptor.indexByteLength,
    indexPath: descriptor.indexPath,
    indexSha256: descriptor.indexSha256,
    schemaVersion: descriptor.schemaVersion,
    signature: {
      algorithm: descriptor.signature.algorithm,
      keyId: descriptor.signature.keyId,
      value: descriptor.signature.value,
    },
    trustDomain: descriptor.trustDomain,
  }));
}

async function signedChain(
  overrides: Partial<Pick<
    RegistrySnapshotDescriptorWireV1,
    'contentBaseUrl' | 'createdAt' | 'expiresAt' | 'trustDomain'
  >> = {},
) {
  const keyPair = await globalThis.crypto.subtle.generateKey(
    { name: 'Ed25519' },
    true,
    ['sign', 'verify'],
  );
  if (!('privateKey' in keyPair)) {
    throw new TypeError('Expected Ed25519 key pair');
  }
  const rawPublicKey = new Uint8Array(await globalThis.crypto.subtle.exportKey(
    'raw',
    keyPair.publicKey,
  ));
  const indexBytes = new TextEncoder().encode(
    '{"cardManifests":[],"packages":[],"schemaVersion":1}',
  );
  const indexSha256 = await sha256Hex(indexBytes);
  const unsigned = {
    schemaVersion: 1,
    trustDomain: 'preview',
    generation: '1',
    createdAt: '2026-07-20T00:00:00.000Z',
    expiresAt: '2026-07-27T00:00:00.000Z',
    contentBaseUrl,
    indexPath:
      `workshop-static/registry/v1/indexes/${indexSha256}.json`,
    indexSha256,
    indexByteLength: indexBytes.byteLength,
    signature: {
      algorithm: 'Ed25519',
      keyId,
      value: 'A'.repeat(86),
    },
    ...overrides,
  } as const;
  const signature = new Uint8Array(await globalThis.crypto.subtle.sign(
    { name: 'Ed25519' },
    keyPair.privateKey,
    Uint8Array.from(
      createRegistrySnapshotProtectedSignatureBytesV1(unsigned).bytes,
    ).buffer,
  ));
  const descriptor = registrySnapshotDescriptorWireSchemaV1.parse({
    ...unsigned,
    signature: {
      ...unsigned.signature,
      value: base64Url(signature),
    },
  });
  const descriptorBytes = canonicalDescriptorBytes(descriptor);
  return Object.freeze({
    descriptor,
    descriptorBytes,
    descriptorHash: await sha256Hex(descriptorBytes),
    indexBytes,
    rawPublicKey,
  });
}

function environment(rawPublicKey: Uint8Array) {
  return {
    DAOYUAN_WORKSHOP_R2_ACCOUNT_ID: 'a'.repeat(32),
    DAOYUAN_WORKSHOP_R2_ACCESS_KEY_ID: 'readiness-test-access-key',
    DAOYUAN_WORKSHOP_R2_SECRET_ACCESS_KEY: 'readiness-test-secret-key',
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
    DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: publicOrigin,
    DAOYUAN_ENVIRONMENT: 'preview',
  } as const;
}

function privateBlob(
  bytes: Uint8Array,
  metadata: Partial<WorkshopBlobMetadata<'private'>> = {},
): WorkshopBlobRead<'private'> {
  return {
    stream: new Response(Uint8Array.from(bytes)).body!,
    metadata: {
      pathname: 'workshop-static/registry/v1/current.json',
      url:
        'https://private-provider.example/workshop-static/registry/v1/current.json',
      contentType: 'application/json',
      contentDisposition: 'inline',
      cacheControl: 'private, no-store',
      etag: '"current"',
      size: bytes.byteLength,
      uploadedAt: new Date('2026-07-20T00:00:00.000Z'),
      ...metadata,
    },
  };
}

function publicBlob(
  descriptor: RegistrySnapshotDescriptorWireV1,
  bytes: Uint8Array,
  metadata: Partial<WorkshopBlobMetadata<'public'>> = {},
): WorkshopBlobRead<'public'> {
  const url = `${publicOrigin}/${descriptor.indexPath}`;
  return {
    stream: new Response(Uint8Array.from(bytes)).body!,
    metadata: {
      pathname: descriptor.indexPath,
      url,
      downloadUrl: `${url}?download=1`,
      contentType: 'application/json',
      contentDisposition: 'inline',
      cacheControl: 'public, max-age=31536000, immutable',
      etag: `"${descriptor.indexSha256}"`,
      size: bytes.byteLength,
      uploadedAt: new Date('2026-07-20T00:00:00.000Z'),
      ...metadata,
    },
  };
}

type SignedChain = Awaited<ReturnType<typeof signedChain>>;

function durableState(chain: SignedChain): WorkshopRegistryReadinessDurableState {
  const snapshotId = '0198467b-8c00-7000-8000-000000000001';
  const indexObjectId = '0198467b-8c00-7000-8000-000000000002';
  return {
    head: {
      snapshotId,
      trustDomain: 'preview',
    },
    snapshot: {
      snapshotId,
      indexObjectId,
      environment: 'preview',
      trustDomain: 'preview',
      generation: chain.descriptor.generation,
      indexPathname: chain.descriptor.indexPath,
      indexSha256: chain.descriptor.indexSha256,
      indexByteLength: chain.descriptor.indexByteLength,
      status: 'published',
      descriptorEnvelope: chain.descriptor,
      descriptorHash: chain.descriptorHash,
      publishedPointerEtag: '"current"',
    },
    indexObject: {
      objectId: indexObjectId,
      environment: 'preview',
      trustDomain: 'preview',
      kind: 'index',
      pathname: chain.descriptor.indexPath,
      canonicalSha256: chain.descriptor.indexSha256,
      canonicalByteLength: chain.descriptor.indexByteLength,
      status: 'verified',
      url: `${publicOrigin}/${chain.descriptor.indexPath}`,
      etag: `"${chain.descriptor.indexSha256}"`,
    },
  };
}

function readinessDatabase(
  chain: SignedChain,
  input: Readonly<{
    environment?: 'preview' | 'production';
    current?: () => WorkshopRegistryReadinessDurableState | null;
  }> = {},
): WorkshopRegistryReadinessDatabasePort {
  return {
    environment: input.environment ?? 'preview',
    readCurrentState: vi.fn(async () => (
      input.current ? input.current() : durableState(chain)
    )),
  };
}

function readinessBlob(
  chain: SignedChain,
  input: Readonly<{
    environment?: 'preview' | 'production';
    current?: () => WorkshopBlobRead<'private'> | null;
    index?: () => WorkshopBlobRead<'public'> | null;
  }> = {},
): WorkshopRegistryReadinessBlobPort {
  return {
    environment: input.environment ?? 'preview',
    readCurrentPointerFresh:
      vi.fn(async () => input.current?.() ?? privateBlob(chain.descriptorBytes)),
    readPublicIndexFresh:
      vi.fn(async () => input.index?.()
        ?? publicBlob(chain.descriptor, chain.indexBytes)),
  };
}

function probe(
  chain: SignedChain,
  blob: WorkshopRegistryReadinessBlobPort,
  database: WorkshopRegistryReadinessDatabasePort = readinessDatabase(chain),
) {
  return probeWorkshopRegistryReadiness(
    environment(chain.rawPublicKey),
    { blob, database, observedAtEpochMilliseconds },
  );
}

describe('Workshop Registry production readiness composition', () => {
  it('binds one durable head to the private pointer and authenticated public Index', async () => {
    const chain = await signedChain();
    const database = readinessDatabase(chain);
    const blob = readinessBlob(chain);

    await expect(probe(chain, blob, database)).resolves.toBeUndefined();

    expect(database.readCurrentState).toHaveBeenCalledWith({
      signal: expect.any(AbortSignal),
    });
    expect(blob.readCurrentPointerFresh).toHaveBeenCalledWith({
      bodyTimeoutMs: 12_000,
      signal: expect.any(AbortSignal),
    });
    expect(blob.readPublicIndexFresh).toHaveBeenCalledWith(
      chain.descriptor.indexPath,
      {
        bodyTimeoutMs: 12_000,
        signal: expect.any(AbortSignal),
      },
    );
    const databaseSignal = vi.mocked(database.readCurrentState).mock.calls[0]?.[0]
      .signal;
    expect(
      vi.mocked(blob.readCurrentPointerFresh).mock.calls[0]?.[0]?.signal,
    ).toBe(databaseSignal);
    expect(
      vi.mocked(blob.readPublicIndexFresh).mock.calls[0]?.[1]?.signal,
    ).toBe(databaseSignal);
  });

  it('accepts a canonical private pointer URL under a provider namespace', async () => {
    const chain = await signedChain();
    const blob = readinessBlob(chain, {
      current: () => privateBlob(chain.descriptorBytes, {
        url: 'https://account.r2.cloudflarestorage.com/private-bucket/workshop-static/registry/v1/current.json',
      }),
    });

    await expect(probe(chain, blob)).resolves.toBeUndefined();
  });

  it.each([
    'http://private-provider.example/workshop-static/registry/v1/current.json',
    'https://private-provider.example/workshop-static/registry/v1/current.json?version=1',
    'https://private-provider.example/workshop-static/registry/v1/other.json',
  ])('rejects a non-canonical private pointer URL: %s', async (url) => {
    const chain = await signedChain();
    const blob = readinessBlob(chain, {
      current: () => privateBlob(chain.descriptorBytes, { url }),
    });

    await expect(probe(chain, blob)).rejects.toThrow(
      'readiness object is invalid',
    );
  });

  it('starts the pointer read in parallel when the durable database has no current head', async () => {
    const chain = await signedChain();
    const database = readinessDatabase(chain, { current: () => null });
    const blob = readinessBlob(chain);

    await expect(probe(chain, blob, database)).rejects.toThrow(
      'durable head is unavailable',
    );

    expect(blob.readCurrentPointerFresh).toHaveBeenCalledOnce();
    expect(blob.readPublicIndexFresh).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: 'Blob',
      ports: (chain: SignedChain) => ({
        blob: readinessBlob(chain, { environment: 'production' }),
        database: readinessDatabase(chain),
      }),
    },
    {
      name: 'database',
      ports: (chain: SignedChain) => ({
        blob: readinessBlob(chain),
        database: readinessDatabase(chain, { environment: 'production' }),
      }),
    },
  ])('rejects a $name environment mismatch before any I/O', async ({ ports }) => {
    const chain = await signedChain();
    const { blob, database } = ports(chain);

    await expect(probe(chain, blob, database)).rejects.toThrow(
      'readiness environment is invalid',
    );

    expect(database.readCurrentState).not.toHaveBeenCalled();
    expect(blob.readCurrentPointerFresh).not.toHaveBeenCalled();
    expect(blob.readPublicIndexFresh).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: 'head trust domain',
      drift: (state: WorkshopRegistryReadinessDurableState) => ({
        ...state,
        head: { ...state.head, trustDomain: 'production' },
      }),
    },
    {
      name: 'snapshot trust domain',
      drift: (state: WorkshopRegistryReadinessDurableState) => ({
        ...state,
        snapshot: { ...state.snapshot, trustDomain: 'production' },
      }),
    },
    {
      name: 'generation',
      drift: (state: WorkshopRegistryReadinessDurableState) => ({
        ...state,
        snapshot: { ...state.snapshot, generation: '2' },
      }),
    },
    {
      name: 'head snapshot identity',
      drift: (state: WorkshopRegistryReadinessDurableState) => ({
        ...state,
        head: {
          ...state.head,
          snapshotId: '0198467b-8c00-7000-8000-000000000003',
        },
      }),
    },
    {
      name: 'snapshot Index object identity',
      drift: (state: WorkshopRegistryReadinessDurableState) => ({
        ...state,
        snapshot: {
          ...state.snapshot,
          indexObjectId: '0198467b-8c00-7000-8000-000000000004',
        },
      }),
    },
    {
      name: 'descriptor hash',
      drift: (state: WorkshopRegistryReadinessDurableState) => ({
        ...state,
        snapshot: { ...state.snapshot, descriptorHash: 'f'.repeat(64) },
      }),
    },
    {
      name: 'descriptor envelope',
      drift: (state: WorkshopRegistryReadinessDurableState) => ({
        ...state,
        snapshot: { ...state.snapshot, descriptorEnvelope: { schemaVersion: 1 } },
      }),
    },
    {
      name: 'current ETag',
      drift: (state: WorkshopRegistryReadinessDurableState) => ({
        ...state,
        snapshot: { ...state.snapshot, publishedPointerEtag: '"old"' },
      }),
    },
    {
      name: 'Index pathname',
      drift: (state: WorkshopRegistryReadinessDurableState) => ({
        ...state,
        indexObject: { ...state.indexObject, pathname: 'wrong.json' },
      }),
    },
    {
      name: 'Index hash',
      drift: (state: WorkshopRegistryReadinessDurableState) => ({
        ...state,
        indexObject: { ...state.indexObject, canonicalSha256: 'f'.repeat(64) },
      }),
    },
    {
      name: 'Index byte length',
      drift: (state: WorkshopRegistryReadinessDurableState) => ({
        ...state,
        snapshot: { ...state.snapshot, indexByteLength: 1 },
      }),
    },
    {
      name: 'Index object URL',
      drift: (state: WorkshopRegistryReadinessDurableState) => ({
        ...state,
        indexObject: { ...state.indexObject, url: 'https://other.example/index.json' },
      }),
    },
    {
      name: 'snapshot status',
      drift: (state: WorkshopRegistryReadinessDurableState) => ({
        ...state,
        snapshot: { ...state.snapshot, status: 'superseded' },
      }),
    },
    {
      name: 'Index object status',
      drift: (state: WorkshopRegistryReadinessDurableState) => ({
        ...state,
        indexObject: { ...state.indexObject, status: 'written' },
      }),
    },
  ])('rejects durable $name drift before reading the public Index', async ({
    drift,
  }) => {
    const chain = await signedChain();
    const database = readinessDatabase(chain, {
      current: () => drift(durableState(chain)),
    });
    const blob = readinessBlob(chain);

    await expect(probe(chain, blob, database)).rejects.toThrow(
      'durable state is invalid',
    );

    expect(blob.readPublicIndexFresh).not.toHaveBeenCalled();
  });

  it('reports both observed states when multiple durable comparisons fail', async () => {
    const chain = await signedChain();
    const state = durableState(chain);
    const driftedState: WorkshopRegistryReadinessDurableState = {
      ...state,
      snapshot: {
        ...state.snapshot,
        generation: '2',
        descriptorHash: 'f'.repeat(64),
        publishedPointerEtag: '"old"',
        descriptorEnvelope: { ...chain.descriptor, generation: '2' },
      },
      indexObject: {
        ...state.indexObject,
        canonicalByteLength: chain.descriptor.indexByteLength + 1,
        status: 'written',
      },
    };
    const blob = readinessBlob(chain);
    const error = await probe(chain, blob, readinessDatabase(chain, {
      current: () => driftedState,
    })).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(TypeError);
    const serialized = serializeFailure(error);
    expect(serialized).toMatchObject({
      message: 'Workshop Registry durable state is invalid',
      properties: {
        registryState: {
          expected: {
            environment: 'preview',
            trustDomain: 'preview',
            indexUrl: state.indexObject.url,
          },
          pointer: {
            descriptorHash: chain.descriptorHash,
            currentEtag: '"current"',
            descriptor: {
              generation: '1',
              indexByteLength: chain.descriptor.indexByteLength,
              keyId,
            },
          },
          durable: {
            head: state.head,
            snapshot: {
              generation: '2',
              descriptorHash: 'f'.repeat(64),
              publishedPointerEtag: '"old"',
            },
            indexObject: driftedState.indexObject,
            descriptor: { generation: '2' },
          },
          descriptorMatchesPointer: false,
        },
      },
    });
    const logged = JSON.stringify(serialized);
    expect(logged).not.toContain(chain.descriptor.signature.value);
    expect(logged).not.toContain('descriptorEnvelope');
    expect(logged).not.toContain('readiness-test-secret-key');
    expect(logged).not.toContain('[Truncated]');
    expect(blob.readPublicIndexFresh).not.toHaveBeenCalled();
  });

  it('rejects a durable Index object ETag that differs from the provider', async () => {
    const chain = await signedChain();
    const database = readinessDatabase(chain, {
      current: () => {
        const state = durableState(chain);
        return {
          ...state,
          indexObject: { ...state.indexObject, etag: '"old"' },
        };
      },
    });
    const blob = readinessBlob(chain);

    await expect(probe(chain, blob, database)).rejects.toThrow(
      'readiness object is invalid',
    );

    expect(blob.readPublicIndexFresh).toHaveBeenCalledOnce();
  });

  it.each([
    {
      name: 'trust domain',
      descriptor: {
        trustDomain: 'production' as const,
      },
    },
    {
      name: 'public origin',
      descriptor: {
        contentBaseUrl: 'https://other-content.example/',
      },
    },
    {
      name: 'freshness',
      descriptor: {
        createdAt: '2026-07-01T00:00:00.000Z',
        expiresAt: '2026-07-08T00:00:00.000Z',
      },
    },
  ])('rejects a signed pointer with mismatched $name', async ({ descriptor }) => {
    const chain = await signedChain(descriptor);
    const blob = readinessBlob(chain);

    await expect(probe(chain, blob)).rejects.toThrow();

    expect(blob.readPublicIndexFresh).not.toHaveBeenCalled();
  });

  it('rejects an invalid pointer signature before reading the public Index', async () => {
    const chain = await signedChain();
    const tamperedDescriptorBytes = canonicalDescriptorBytes(
      registrySnapshotDescriptorWireSchemaV1.parse({
        ...chain.descriptor,
        signature: {
          ...chain.descriptor.signature,
          value: `${
            chain.descriptor.signature.value.startsWith('A') ? 'B' : 'A'
          }${chain.descriptor.signature.value.slice(1)}`,
        },
      }),
    );
    const blob = readinessBlob(chain, {
      current: () => privateBlob(tamperedDescriptorBytes),
    });

    await expect(probe(chain, blob)).rejects.toThrow(
      'readiness verification failed',
    );

    expect(blob.readPublicIndexFresh).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: 'pathname',
      metadata: { pathname: 'workshop-static/registry/v1/indexes/wrong.json' },
    },
    {
      name: 'media type',
      metadata: { contentType: 'text/plain' },
    },
    {
      name: 'declared size',
      metadata: { size: 1 },
    },
    {
      name: 'canonical public URL',
      metadata: { url: 'https://other-content.example/index.json' },
    },
    {
      name: 'provider ETag',
      metadata: { etag: '"old"' },
    },
    {
      name: 'provider download URL',
      metadata: {
        downloadUrl: 'https://other-content.example/index.json?download=1',
      },
    },
  ])('rejects public Index metadata with a mismatched $name', async ({ metadata }) => {
    const chain = await signedChain();
    const blob = readinessBlob(chain, {
      index: () => publicBlob(chain.descriptor, chain.indexBytes, metadata),
    });

    await expect(probe(chain, blob)).rejects.toThrow(
      'readiness object is invalid',
    );
  });

  it('rejects Index bytes whose exact size is valid but SHA-256 is not', async () => {
    const chain = await signedChain();
    const tampered = Uint8Array.from(chain.indexBytes);
    tampered[tampered.byteLength - 1] ^= 1;
    const blob = readinessBlob(chain, {
      index: () => publicBlob(chain.descriptor, tampered, {
        size: chain.descriptor.indexByteLength,
      }),
    });

    await expect(probe(chain, blob)).rejects.toThrow(
      'readiness verification failed',
    );
  });

  it('does not await a provider cancel Promise when Index metadata is invalid', async () => {
    const chain = await signedChain();
    const cancel = vi.fn<() => Promise<void>>(
      () => new Promise<void>(() => undefined),
    );
    const blob = readinessBlob(chain, {
      index: () => ({
        ...publicBlob(chain.descriptor, chain.indexBytes, {
          contentType: 'text/plain',
        }),
        stream: new ReadableStream<Uint8Array>({ cancel }),
      }),
    });
    const outcome = await probe(chain, blob).then(
      () => ({ kind: 'resolved' as const }),
      (error: unknown) => ({ kind: 'rejected' as const, error }),
    );

    expect(outcome).toMatchObject({
      kind: 'rejected',
      error: expect.any(TypeError),
    });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('bounds the complete probe when the database ignores its AbortSignal', async () => {
    const chain = await signedChain();
    const database: WorkshopRegistryReadinessDatabasePort = {
      environment: 'preview',
      readCurrentState: vi.fn(
        () => new Promise<WorkshopRegistryReadinessDurableState | null>(
          () => undefined,
        ),
      ),
    };
    const blob = readinessBlob(chain);
    vi.useFakeTimers();
    try {
      const result = probe(chain, blob, database);
      const assertion = expect(result).rejects.toThrow(
        'Workshop Registry readiness deadline exceeded',
      );

      await vi.advanceTimersByTimeAsync(12_000);

      await assertion;
      expect(database.readCurrentState).toHaveBeenCalledWith({
        signal: expect.objectContaining({ aborted: true }),
      });
      expect(blob.readCurrentPointerFresh).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('normalizes database failures and keeps the provider error as their cause', async () => {
    const chain = await signedChain();
    const providerError = new Error('database host internal.example is unavailable');
    const database: WorkshopRegistryReadinessDatabasePort = {
      environment: 'preview',
      readCurrentState: vi.fn(async () => {
        throw providerError;
      }),
    };

    const error = await probe(chain, readinessBlob(chain), database).catch((caught: unknown) => caught);
    expect(error).toMatchObject({
      message: 'Workshop Registry readiness verification failed',
      cause: providerError,
    });
  });
});
