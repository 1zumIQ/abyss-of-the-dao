import { describe, expect, it, vi } from 'vitest';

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
    '{"cardManifests":[],"packages":[],"schemaVersion":3}',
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
  return Object.freeze({
    descriptor,
    descriptorBytes: canonicalDescriptorBytes(descriptor),
    indexBytes,
    rawPublicKey,
  });
}

function environment(rawPublicKey: Uint8Array) {
  return {
    BLOB_PRIVATE_WORKSHOP_PREVIEW_READ_WRITE_TOKEN: 'private-test-token',
    BLOB_PUBLIC_WORKSHOP_PREVIEW_READ_WRITE_TOKEN: 'public-test-token',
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
    VERCEL_ENV: 'preview',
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
      url: 'https://private-provider.example/current.json',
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

function readinessPort(
  chain: Awaited<ReturnType<typeof signedChain>>,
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

describe('Workshop Registry production readiness composition', () => {
  it('verifies one uncached private pointer and its exact authenticated public Index', async () => {
    const chain = await signedChain();
    const blob = readinessPort(chain);

    await expect(probeWorkshopRegistryReadiness(
      environment(chain.rawPublicKey),
      { blob, observedAtEpochMilliseconds },
    )).resolves.toBeUndefined();

    expect(blob.readCurrentPointerFresh).toHaveBeenCalledWith({
      bodyTimeoutMs: 30_000,
      signal: expect.any(AbortSignal),
    });
    expect(blob.readPublicIndexFresh).toHaveBeenCalledWith(
      chain.descriptor.indexPath,
      {
        bodyTimeoutMs: 30_000,
        signal: expect.any(AbortSignal),
      },
    );
  });

  it('fails before provider reads when the authenticated Blob environment diverges', async () => {
    const chain = await signedChain();
    const blob = readinessPort(chain, { environment: 'production' });

    await expect(probeWorkshopRegistryReadiness(
      environment(chain.rawPublicKey),
      { blob, observedAtEpochMilliseconds },
    )).rejects.toThrow('readiness environment is invalid');

    expect(blob.readCurrentPointerFresh).not.toHaveBeenCalled();
    expect(blob.readPublicIndexFresh).not.toHaveBeenCalled();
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
  ])('rejects a signed descriptor with a mismatched $name', async ({ descriptor }) => {
    const chain = await signedChain(descriptor);
    const blob = readinessPort(chain);

    await expect(probeWorkshopRegistryReadiness(
      environment(chain.rawPublicKey),
      { blob, observedAtEpochMilliseconds },
    )).rejects.toThrow();

    expect(blob.readPublicIndexFresh).not.toHaveBeenCalled();
  });

  it('rejects an invalid current-pointer signature before reading the public store', async () => {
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
    const blob = readinessPort(chain, {
      current: () => privateBlob(tamperedDescriptorBytes),
    });

    await expect(probeWorkshopRegistryReadiness(
      environment(chain.rawPublicKey),
      { blob, observedAtEpochMilliseconds },
    )).rejects.toThrow();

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
      name: 'provider download URL',
      metadata: {
        downloadUrl: 'https://other-content.example/index.json?download=1',
      },
    },
  ])('rejects public Index metadata with a mismatched $name', async ({ metadata }) => {
    const chain = await signedChain();
    const blob = readinessPort(chain, {
      index: () => publicBlob(chain.descriptor, chain.indexBytes, metadata),
    });

    await expect(probeWorkshopRegistryReadiness(
      environment(chain.rawPublicKey),
      { blob, observedAtEpochMilliseconds },
    )).rejects.toThrow('readiness object is invalid');
  });

  it('does not await a provider cancel Promise when Index metadata is invalid', async () => {
    const chain = await signedChain();
    const cancel = vi.fn<() => Promise<void>>(
      () => new Promise<void>(() => undefined),
    );
    const blob = readinessPort(chain, {
      index: () => ({
        ...publicBlob(chain.descriptor, chain.indexBytes, {
          contentType: 'text/plain',
        }),
        stream: new ReadableStream<Uint8Array>({ cancel }),
      }),
    });
    const probe = probeWorkshopRegistryReadiness(
      environment(chain.rawPublicKey),
      { blob, observedAtEpochMilliseconds },
    ).then(
      () => ({ kind: 'resolved' as const }),
      (error: unknown) => ({ kind: 'rejected' as const, error }),
    );
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const guard = new Promise<Readonly<{ kind: 'guard-timeout' }>>((resolve) => {
      timeout = setTimeout(() => resolve({ kind: 'guard-timeout' }), 100);
    });

    try {
      const outcome = await Promise.race([probe, guard]);

      expect(outcome).toMatchObject({
        kind: 'rejected',
        error: expect.objectContaining({
          message: 'Workshop Registry readiness object is invalid',
        }),
      });
      expect(cancel).toHaveBeenCalledOnce();
    } finally {
      clearTimeout(timeout);
    }
  });

  it('bounds the complete probe when a provider ignores its AbortSignal', async () => {
    const chain = await signedChain();
    const blob: WorkshopRegistryReadinessBlobPort = {
      environment: 'preview',
      readCurrentPointerFresh: vi.fn(
        () => new Promise<WorkshopBlobRead<'private'> | null>(
          () => undefined,
        ),
      ),
      readPublicIndexFresh: vi.fn(),
    };
    vi.useFakeTimers();
    try {
      const result = probeWorkshopRegistryReadiness(
        environment(chain.rawPublicKey),
        { blob, observedAtEpochMilliseconds },
      );
      const assertion = expect(result).rejects.toThrow(
        'Workshop Registry readiness deadline exceeded',
      );

      await vi.advanceTimersByTimeAsync(30_000);

      await assertion;
      expect(blob.readCurrentPointerFresh).toHaveBeenCalledWith({
        bodyTimeoutMs: 30_000,
        signal: expect.objectContaining({ aborted: true }),
      });
      expect(blob.readPublicIndexFresh).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects Index bytes whose exact size is valid but SHA-256 is not', async () => {
    const chain = await signedChain();
    const tampered = Uint8Array.from(chain.indexBytes);
    tampered[tampered.byteLength - 1] ^= 1;
    const blob = readinessPort(chain, {
      index: () => publicBlob(chain.descriptor, tampered, {
        size: chain.descriptor.indexByteLength,
      }),
    });

    await expect(probeWorkshopRegistryReadiness(
      environment(chain.rawPublicKey),
      { blob, observedAtEpochMilliseconds },
    )).rejects.toThrow();
  });
});
