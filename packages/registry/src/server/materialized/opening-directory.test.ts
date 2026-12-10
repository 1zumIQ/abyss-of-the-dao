import { generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { buildOpeningDirectory } from '@daoyuan/domain/opening/directory-projection';
import { identifyOpeningDirectory, openingDirectoryLocator } from '@daoyuan/domain/registry/opening-directory';
import {
  identifyRegistryIndex,
  registryIndexWireSchemaV2,
  createRegistrySnapshotProtectedSignatureBytesV1,
  encodeRegistryCanonicalJson,
} from '@daoyuan/domain/registry/snapshot';
import { registrySnapshotDescriptorWireSchemaV1 } from '@daoyuan/domain/registry/authority';
import { createWorkshopMaterializedRegistryRuntime } from './read-runtime';
import { createMaterializedOpeningDirectoryReader } from './opening-directory';
import type { WorkshopBlobReadStorePort } from '@daoyuan/blob/workshop';

// Counts directory decodes: each directory is decoded at most once per isolate.
const directoryDecodes = vi.hoisted(() => ({ count: 0 }));
vi.mock('@daoyuan/domain/registry/opening-directory', async (importOriginal) => {
  const original = await importOriginal<typeof import('@daoyuan/domain/registry/opening-directory')>();
  return {
    ...original,
    authenticateOpeningDirectoryCanonicalBytes: async (
      ...input: Parameters<typeof original.authenticateOpeningDirectoryCanonicalBytes>
    ) => {
      const authenticated = await original.authenticateOpeningDirectoryCanonicalBytes(...input);
      return {
        decode() {
          directoryDecodes.count += 1;
          return authenticated.decode();
        },
      };
    },
  };
});

const origin = 'https://opening-content.example';
const keyId = 'opening-preview';
const packageId = 'dlc:daoyuan.opening_fixture';
const packageRecordId = '018f0000-0000-7000-8000-000000000001';
const entryId = 'entry_018f0000-0000-7000-8000-000000000001';
const content = (name: string) => buildOpeningDirectory([{
  packageId, version: '1.0.0', displayName: '开局合集',
  openingPresets: { [entryId]: { displayName: name, scope: 'partial', values: { protagonist: { name } } } },
  openingPresetOrder: [entryId],
}]);

async function fixture(name: string | null = '初见') {
  const now = Date.now();
  const directory = await identifyOpeningDirectory(name === null ? buildOpeningDirectory([]) : content(name));
  const locator = openingDirectoryLocator(directory);
  const index = registryIndexWireSchemaV2.parse({
    schemaVersion: 2, cardManifests: [], openingDirectory: locator,
    packages: name === null ? [] : [{ packageId, type: 'dlc', publisher: null, availability: 'available', releases: [{
      version: '1.0.0', displayName: '开局合集', summary: '开局合集', tags: [],
      publishedAt: new Date(now - 2000).toISOString(), availability: 'available',
      artifact: { sha256: 'a'.repeat(64), byteLength: 256, mediaType: 'application/vnd.daoyuan.dymod+zip' },
      dependencies: {}, conflicts: {}, thumbnail: null,
      releaseDocument: { pathname: `packages/${packageRecordId}/releases/1.0.0/release-document.json`, sha256: 'b'.repeat(64), byteLength: 512, mediaType: 'application/json' },
      counts: { dependencies: 0, conflicts: 0, worldbookEntries: 0, characterEntries: 0, regexEntries: 0, styles: 0, assets: 0, openingPresets: 1 },
    }] }],
  });
  const indexIdentity = await identifyRegistryIndex(index);
  const pair = generateKeyPairSync('ed25519');
  const rawKey = pair.publicKey.export({ format: 'jwk' }).x!;
  const unsigned = {
    schemaVersion: 1 as const, trustDomain: 'preview' as const, generation: '1',
    createdAt: new Date(now - 1000).toISOString(), expiresAt: new Date(now - 1000 + 7 * 24 * 60 * 60 * 1000).toISOString(),
    contentBaseUrl: `${origin}/`, indexPath: `workshop-static/registry/v1/indexes/${indexIdentity.sha256}.json`,
    indexSha256: indexIdentity.sha256, indexByteLength: indexIdentity.byteLength,
    signature: { algorithm: 'Ed25519' as const, keyId, value: 'A'.repeat(86) },
  };
  const descriptor = { ...unsigned, signature: { ...unsigned.signature, value: sign(null, createRegistrySnapshotProtectedSignatureBytesV1(unsigned).bytes, pair.privateKey).toString('base64url') } };
  let pointerBytes = encodeRegistryCanonicalJson(registrySnapshotDescriptorWireSchemaV1, descriptor).bytes;
  let directoryBytes = directory.identity.bytes;
  let indexBytes = indexIdentity.bytes;
  const get = vi.fn<WorkshopBlobReadStorePort<'private'>['get']>(async pathname => ({
    stream: new Response(Uint8Array.from(pointerBytes)).body!,
    metadata: { pathname, url: 'https://private.example/current.json', contentType: 'application/json', contentDisposition: 'inline', cacheControl: 'private, no-store', etag: '"current"', size: pointerBytes.byteLength, uploadedAt: new Date(now) },
  }));
  const fetch = vi.fn(async (url: string, options: { cache: 'no-store' | 'force-cache'; signal: AbortSignal }) => {
    void options;
    const bytes = url === `${origin}/${descriptor.indexPath}` ? indexBytes
      : url === `${origin}/${locator.pathname}` ? directoryBytes : null;
    return bytes ? new Response(Uint8Array.from(bytes), { headers: { 'content-length': String(bytes.byteLength) } }) : new Response(null, { status: 404 });
  });
  const runtime = createWorkshopMaterializedRegistryRuntime({
    configuration: {
      trustDomain: 'preview',
      publicOrigin: origin,
      keys: [{ keyId, rawPublicKey: Uint8Array.from(Buffer.from(rawKey, 'base64url')) }],
    },
    currentPointerStore: () => ({ access: 'private', get }), fetch,
  });
  return { directory, locator, descriptor, index, runtime, get, fetch, now,
    setDirectoryBytes(bytes: Uint8Array) { directoryBytes = bytes; },
    setIndexBytes(bytes: Uint8Array) { indexBytes = bytes; },
    setPointerBytes(bytes: Uint8Array) { pointerBytes = bytes; },
  };
}

describe('materialized interactive opening directory', () => {
  it('reads one signed pointer, Index and directory; cache hits reread the pointer and never scan RDs', async () => {
    const source = await fixture();
    const read = createMaterializedOpeningDirectoryReader({ loadSnapshot: source.runtime.loadSnapshot, fetchBytes: source.runtime.fetchOpeningDirectoryBytes });
    expect(await read()).toBe(source.directory.identity.canonicalJson);
    expect(await read()).toBe(source.directory.identity.canonicalJson);
    expect(source.get).toHaveBeenCalledTimes(2);
    expect(source.fetch.mock.calls.map(([url]) => url)).toEqual([
      `${origin}/${source.descriptor.indexPath}`, `${origin}/${source.locator.pathname}`,
    ]);
    expect(source.fetch.mock.calls.every(([, options]) => options.cache === 'force-cache')).toBe(true);
  });

  it('returns a legitimate empty V2 directory without release-document requests', async () => {
    const source = await fixture(null);
    const read = createMaterializedOpeningDirectoryReader({ loadSnapshot: source.runtime.loadSnapshot, fetchBytes: source.runtime.fetchOpeningDirectoryBytes });
    expect(JSON.parse(await read())).toEqual({ schemaVersion: 1, data: { sources: [], presets: [], atoms: {} } });
    expect(source.fetch).toHaveBeenCalledTimes(2);
  });

  it('rechecks the full freshness interval on a verified snapshot/directory cache hit', async () => {
    const source = await fixture();
    let observed = source.now;
    const read = createMaterializedOpeningDirectoryReader({ loadSnapshot: source.runtime.loadSnapshot, fetchBytes: source.runtime.fetchOpeningDirectoryBytes, now: () => observed });
    await read();
    observed = Date.parse(source.descriptor.expiresAt);
    await expect(read()).rejects.toMatchObject({ code: 'unavailable' });
    observed = Date.parse(source.descriptor.createdAt) - 1;
    await expect(read()).rejects.toMatchObject({ code: 'unavailable' });
    expect(source.get).toHaveBeenCalledTimes(3);
    expect(source.fetch).toHaveBeenCalledTimes(2);
  });

  it('rejects expiry during the directory fetch, before exposing bytes', async () => {
    const source = await fixture();
    let observed = source.now;
    const read = createMaterializedOpeningDirectoryReader({ loadSnapshot: source.runtime.loadSnapshot, now: () => observed, fetchBytes: async (...args) => {
      const bytes = await source.runtime.fetchOpeningDirectoryBytes(...args);
      observed = Date.parse(source.descriptor.expiresAt);
      return bytes;
    } });
    await expect(read()).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('rejects directory and Index byte tampering under their original authenticated identities', async () => {
    const source = await fixture();
    const changed = source.directory.identity.bytes;
    changed[changed.length - 5] ^= 1;
    source.setDirectoryBytes(changed);
    const read = createMaterializedOpeningDirectoryReader({ loadSnapshot: source.runtime.loadSnapshot, fetchBytes: source.runtime.fetchOpeningDirectoryBytes });
    await expect(read()).rejects.toMatchObject({ code: 'invalid-directory' });
    source.setDirectoryBytes(source.directory.identity.bytes);
    expect(await read()).toBe(source.directory.identity.canonicalJson);
    const other = await fixture();
    other.setIndexBytes(new TextEncoder().encode('{}'));
    await expect(createMaterializedOpeningDirectoryReader({ loadSnapshot: other.runtime.loadSnapshot, fetchBytes: other.runtime.fetchOpeningDirectoryBytes })()).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('rejects a changed descriptor signature before directory content is fetched', async () => {
    const source = await fixture();
    const descriptor = { ...source.descriptor, signature: { ...source.descriptor.signature, value: 'A'.repeat(86) } };
    source.setPointerBytes(new TextEncoder().encode(requireCanonicalJson(descriptor)));
    await expect(createMaterializedOpeningDirectoryReader({ loadSnapshot: source.runtime.loadSnapshot, fetchBytes: source.runtime.fetchOpeningDirectoryBytes })()).rejects.toMatchObject({ code: 'unavailable' });
    expect(source.fetch).not.toHaveBeenCalled();
  });

  it('rejects legacy Index absence, mismatched source counts and invalid directory references', async () => {
    const source = await fixture();
    const snapshot = await source.runtime.loadSnapshot();
    const fetchBytes = vi.fn(async () => source.directory.identity.bytes);
    await expect(createMaterializedOpeningDirectoryReader({ loadSnapshot: async () => ({ ...snapshot, index: { ...snapshot.index, openingDirectory: null } }), fetchBytes })()).rejects.toMatchObject({ code: 'incompatible' });
    expect(fetchBytes).not.toHaveBeenCalled();
    await expect(createMaterializedOpeningDirectoryReader({ loadSnapshot: async () => ({ ...snapshot, index: { ...snapshot.index, packages: [] } }), fetchBytes })()).rejects.toMatchObject({ code: 'invalid-directory' });
    const malformed = structuredClone(source.directory.wire);
    malformed.data.atoms['protagonist.name'] = [999];
    const bytes = new TextEncoder().encode(requireCanonicalJson(malformed));
    const hash = await nativeSubtleForTest().digest('SHA-256', bytes);
    const sha256 = Buffer.from(hash).toString('hex');
    const locator = { pathname: `workshop-static/registry/v1/opening-directories/${sha256}.json`, sha256, byteLength: bytes.byteLength };
    await expect(createMaterializedOpeningDirectoryReader({ loadSnapshot: async () => ({ ...snapshot, index: { ...snapshot.index, openingDirectory: locator } }), fetchBytes: async () => bytes })()).rejects.toMatchObject({ code: 'invalid-directory' });
  });

  it('rejects a mismatched pathname identity and noncanonical bytes even with the matching byte hash', async () => {
    const source = await fixture();
    const snapshot = await source.runtime.loadSnapshot();
    const fetchBytes = vi.fn(async () => source.directory.identity.bytes);
    const wrongPath = { ...source.locator, pathname: `workshop-static/registry/v1/opening-directories/${'f'.repeat(64)}.json` };
    await expect(createMaterializedOpeningDirectoryReader({ loadSnapshot: async () => ({ ...snapshot, index: { ...snapshot.index, openingDirectory: wrongPath } }), fetchBytes })()).rejects.toMatchObject({ code: 'invalid-directory' });
    expect(fetchBytes).not.toHaveBeenCalled();
    const bytes = new TextEncoder().encode(JSON.stringify(source.directory.wire, null, 2));
    const sha256 = Buffer.from(await nativeSubtleForTest().digest('SHA-256', bytes)).toString('hex');
    const locator = { pathname: `workshop-static/registry/v1/opening-directories/${sha256}.json`, sha256, byteLength: bytes.byteLength };
    await expect(createMaterializedOpeningDirectoryReader({ loadSnapshot: async () => ({ ...snapshot, index: { ...snapshot.index, openingDirectory: locator } }), fetchBytes: async () => bytes })()).rejects.toMatchObject({ code: 'invalid-directory' });
  });

  it('enforces expected directory length and a fixed content origin/path before network I/O', async () => {
    const source = await fixture();
    await expect(source.runtime.fetchOpeningDirectoryBytes('https://other.example/directory.json', { cache: 'force-cache', expectedByteLength: 10 })).rejects.toBeInstanceOf(TypeError);
    await expect(source.runtime.fetchOpeningDirectoryBytes(`${origin}/${source.locator.pathname}`, { cache: 'force-cache', expectedByteLength: 8 * 1024 * 1024 + 1 })).rejects.toBeInstanceOf(TypeError);
    expect(source.fetch).not.toHaveBeenCalled();
    await expect(source.runtime.fetchOpeningDirectoryBytes(`${origin}/${source.locator.pathname}`, { cache: 'force-cache', expectedByteLength: source.locator.byteLength + 1 })).rejects.toMatchObject({ code: 'WORKSHOP_REGISTRY_OBJECT_INVALID' });
  });

  it('keeps at most two verified directory hashes', async () => {
    const sources = await Promise.all(['甲', '乙', '丙'].map(name => fixture(name)));
    const snapshots = await Promise.all(sources.map(source => source.runtime.loadSnapshot()));
    let selected = 0;
    const fetchBytes = vi.fn(async (url: string) => {
      const source = sources.find(candidate => url.endsWith(candidate.locator.pathname));
      if (!source) throw new Error('Unknown object');
      return source.directory.identity.bytes;
    });
    const read = createMaterializedOpeningDirectoryReader({ loadSnapshot: async () => snapshots[selected], fetchBytes });
    await read();
    await read();
    expect(fetchBytes).toHaveBeenCalledTimes(1);
    selected = 1; await read();
    selected = 2; await read();
    selected = 0; await read();
    expect(fetchBytes).toHaveBeenCalledTimes(4);
  });

  describe('concurrent cold reads of one directory', () => {
    // A sleep on the virtual clock is a read waiting for another read's lease.
    let clock: TestRunner;
    beforeEach(() => { clock = makeTestRunner(); });
    afterEach(async () => { await clock.dispose(); });

    // Reads verify with real WebCrypto off the event loop, so a loaded runner
    // can spend any number of turns before the digest returns: the bound is
    // wall time, never the virtual clock the leases run on.
    const verification = { timeout: 10_000, interval: 1 } as const;
    async function until(done: () => boolean) {
      await vi.waitFor(() => expect(done()).toBe(true), verification);
    }

    /** Waits until a read polls for another read's lease on the virtual clock. */
    async function waitingForLease() {
      await vi.waitFor(() => clock.nextWakeUp(), verification);
    }

    async function blockedReader() {
      const source = await fixture();
      const snapshot = await source.runtime.loadSnapshot();
      const releases: Array<(bytes: Uint8Array) => void> = [];
      const fetchBytes = vi.fn(() => new Promise<Uint8Array>((resolve) => { releases.push(resolve); }));
      const read = createMaterializedOpeningDirectoryReader({ loadSnapshot: async () => snapshot, fetchBytes, runner: clock.runner });
      return { source, releases, fetchBytes, read };
    }

    it('fetch the directory once', async () => {
      const { source, releases, fetchBytes, read } = await blockedReader();
      const decodesBefore = directoryDecodes.count;

      const first = read();
      await until(() => fetchBytes.mock.calls.length === 1);
      const second = read();
      await waitingForLease();
      expect(fetchBytes).toHaveBeenCalledOnce();
      releases[0]!(source.directory.identity.bytes);
      await expect(first).resolves.toBe(source.directory.identity.canonicalJson);
      // The waiting read wakes on its next poll and finds the settled directory.
      await clock.advance(100);

      await expect(second).resolves.toBe(source.directory.identity.canonicalJson);
      expect(fetchBytes).toHaveBeenCalledOnce();
      expect(directoryDecodes.count - decodesBefore).toBe(1);
    });

    it('take over a read that never settles and still decode the directory once', async () => {
      const { source, releases, fetchBytes, read } = await blockedReader();
      const decodesBefore = directoryDecodes.count;

      const stranded = read();
      await until(() => fetchBytes.mock.calls.length === 1);
      const waiting = read();
      await waitingForLease();
      // Well past any lease: the first request's I/O is treated as stranded.
      await clock.advance(60_000);
      await vi.waitFor(() => expect(fetchBytes).toHaveBeenCalledTimes(2));
      for (const release of releases) release(source.directory.identity.bytes);

      await expect(Promise.all([stranded, waiting])).resolves.toEqual([source.directory.identity.canonicalJson, source.directory.identity.canonicalJson]);
      expect(directoryDecodes.count - decodesBefore).toBe(1);
    });
  });

  it('does not fail a concurrent read when another read of the same directory fails', async () => {
    const source = await fixture();
    const snapshot = await source.runtime.loadSnapshot();
    let failFirst = true;
    const fetchBytes = vi.fn(async () => {
      if (failFirst) {
        failFirst = false;
        throw Object.assign(new Error('synthetic canceled request'), { code: 'ETIMEDOUT' });
      }
      return source.directory.identity.bytes;
    });
    const clock = makeTestRunner();
    const read = createMaterializedOpeningDirectoryReader({ loadSnapshot: async () => snapshot, fetchBytes, runner: clock.runner });
    const reads = Promise.allSettled([read(), read()]);
    // The second read polls the first read's lease; its next poll finds it released.
    await clock.advance(await clock.nextWakeUp());
    const [failed, succeeded] = await reads;
    await clock.dispose();
    expect(failed).toMatchObject({ status: 'rejected', reason: { code: 'unavailable' } });
    expect(succeeded).toEqual({ status: 'fulfilled', value: source.directory.identity.canonicalJson });
  });
});
