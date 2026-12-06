import { createHash, generateKeyPairSync } from 'node:crypto';
import type {
  PutWorkshopBlobInput,
  ServerOwnedBlobPathname,
  WorkshopBlobMetadata,
  WorkshopBlobRead,
  WorkshopBlobStorePort,
  WorkshopRegistryCurrentPointerStorePort,
} from '@daoyuan/blob/workshop';
import type { DymodSigningKeyring, DymodTrustedPublicKeyRegistry } from '@daoyuan/domain/dymod/signing';

export function publicationKeys() {
  const keyPair = generateKeyPairSync('ed25519');
  const signingKey = Object.freeze({
    trustDomain: 'preview' as const,
    keyId: 'preview-registry-v1',
    privateKey: keyPair.privateKey,
  });
  const signingKeys: DymodSigningKeyring = Object.freeze({
    trustDomain: 'preview',
    activeKeyId: signingKey.keyId,
    keyIds: [signingKey.keyId],
    getActiveSigningKey: () => signingKey,
    getSigningKey: (keyId) => keyId === signingKey.keyId ? signingKey : undefined,
    requireSigningKey: (keyId) => {
      if (keyId === signingKey.keyId) return signingKey;
      throw new Error('missing key');
    },
  });
  const trustedPublicKeys: DymodTrustedPublicKeyRegistry = Object.freeze({
    trustDomain: 'preview',
    keyIds: [signingKey.keyId],
    getPublicKey: (keyId) => keyId === signingKey.keyId ? keyPair.publicKey : undefined,
  });
  return { signingKey, signingKeys, trustedPublicKeys };
}

export function bytesFromBody(body: PutWorkshopBlobInput['body']): Uint8Array<ArrayBuffer> {
  if (typeof body === 'string') return new TextEncoder().encode(body);
  if (Buffer.isBuffer(body)) return Uint8Array.from(body);
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  throw new TypeError('Test store accepts only bounded byte bodies');
}

function readable<Access extends 'public' | 'private'>(
  bytes: Uint8Array,
  metadata: WorkshopBlobMetadata<Access>,
): WorkshopBlobRead<Access> {
  return {
    stream: new Blob([Uint8Array.from(bytes)]).stream(),
    metadata,
  };
}

function publicMetadata(
  pathname: ServerOwnedBlobPathname,
  bytes: Uint8Array,
): WorkshopBlobMetadata<'public'> {
  const url = `https://workshop-public.example/${pathname}`;
  return {
    pathname,
    url,
    downloadUrl: `${url}?download=1`,
    contentType: 'application/json',
    contentDisposition: 'inline',
    cacheControl: 'public, max-age=31536000',
    etag: `public-${createHash('sha256').update(bytes).digest('hex')}`,
    size: bytes.byteLength,
    uploadedAt: new Date('2026-07-20T00:00:00Z'),
  };
}

function privateMetadata(
  bytes: Uint8Array,
  etag: string,
): WorkshopBlobMetadata<'private'> {
  return {
    pathname: 'workshop-private/registry/v1/current.json',
    url: 'https://private.example/current.json',
    contentType: 'application/json',
    contentDisposition: 'inline',
    cacheControl: 'private, no-store',
    etag,
    size: bytes.byteLength,
    uploadedAt: new Date('2026-07-20T00:00:00Z'),
  };
}

export function unsupported(): Promise<never> {
  return Promise.reject(new Error('Unexpected test port operation'));
}

export function memoryPublicStore() {
  const objects = new Map<string, { bytes: Uint8Array; metadata: WorkshopBlobMetadata<'public'> }>();
  const reads: string[] = [];
  function seed(pathname: string, bytes: Uint8Array) {
    const metadata = publicMetadata(pathname as ServerOwnedBlobPathname, bytes);
    objects.set(pathname, { bytes: Uint8Array.from(bytes), metadata });
    return metadata;
  }
  const store: WorkshopBlobStorePort<'public'> = {
    access: 'public',
    async get(pathname) {
      reads.push(pathname);
      const stored = objects.get(pathname);
      return stored ? readable<'public'>(stored.bytes, stored.metadata) : null;
    },
    head: async pathname => objects.get(pathname)?.metadata ?? null,
    put: async input => seed(input.pathname, bytesFromBody(input.body)),
    delete: async pathname => { objects.delete(pathname); },
  };
  return { objects, reads, seed, store };
}

export function memoryPointerStore() {
  let current: { bytes: Uint8Array; etag: string } | null = null;
  let sequence = 0;
  function commit(bytes: Uint8Array) {
    current = { bytes: Uint8Array.from(bytes), etag: `pointer-${++sequence}` };
    return privateMetadata(bytes, current.etag);
  }
  const store: WorkshopRegistryCurrentPointerStorePort = {
    readFresh: async () => current && readable<'private'>(current.bytes, privateMetadata(current.bytes, current.etag)),
    async createIfAbsent(input) {
      if (current) return { status: 'conflict' };
      return { status: 'created', blob: commit(bytesFromBody(input.body)) };
    },
    async compareAndSwap(input) {
      if (current?.etag !== input.expectedEtag) return { status: 'conflict' };
      return { status: 'swapped', blob: commit(bytesFromBody(input.body)) };
    },
  };
  return { store, commit, get current() { return current; } };
}
