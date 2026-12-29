import { deferred } from '../../testing/deferred';
import { readWorkshopAuthenticatedExactResourceBytes } from './authenticated-resource-reader';
import { regexIndexRelease } from '../../testing/index-release';
import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';

import {
  REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
  decodeRegistryIndexWire,
  registryReleaseRuntimeEntryCount,
  type RegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/snapshot-limits';
import { contentBaseUrl, createdAt, expiresAt, snapshotHandle } from '../../testing/snapshot-handle';
import {
  decodeReleaseDocumentWire,
  encodeReleaseDocumentWireAt,
  identifyReleaseDocument,
  releaseDocumentWireSchemaV1,
} from '@daoyuan/domain/registry/release-document';

import {
  WorkshopConsumerReleaseContentCancelledError,
} from './consumer-contracts';
import {
  RELEASE_DOCUMENT_DEADLINE_MS,
  createWorkshopConsumerReleaseContentSession,
} from './consumer-release-content-session';
import type {
  WorkshopConsumerReleaseDocumentFetch,
} from './authenticated-release-document-fetch';
import type {
  WorkshopRegistrySnapshotHandle,
} from './snapshot-client';

vi.mock('@daoyuan/workshop-observability/browser-reporter', () => ({
  reportWorkshopClientFailure: vi.fn(),
}));

// Counts the sources the session formats and measures for selected entries and styles.
const sourceFormats = vi.hoisted(() => ({ count: 0 }));
// Makes the overview projection of a verified document throw.
const projection = vi.hoisted((): { failure: Error | null } => ({ failure: null }));
vi.mock('@daoyuan/registry/domain/release-document-presentation', async (importOriginal) => {
  const original = await importOriginal<typeof import('@daoyuan/registry/domain/release-document-presentation')>();
  return {
    ...original,
    projectConsumerReleaseContent: (...args: Parameters<typeof original.projectConsumerReleaseContent>) => {
      if (projection.failure) throw projection.failure;
      return original.projectConsumerReleaseContent(...args);
    },
    measureConsumerReleaseTextSource: (source: string) => {
      sourceFormats.count += 1;
      return original.measureConsumerReleaseTextSource(source);
    },
  };
});

beforeEach(() => vi.mocked(reportWorkshopClientFailure).mockClear());

const clocks: TestRunner[] = [];

/** A virtual clock for one test's session; the test's end disposes it. */
function virtualClock(): TestRunner {
  const clock = makeTestRunner();
  clocks.push(clock);
  return clock;
}

afterEach(async () => {
  for (const clock of clocks.splice(0)) await clock.dispose();
});

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const version = '1.0.0';

const sha = (ordinal: number) => ordinal.toString(16).padStart(64, '0');
const recordId = (ordinal: number) => (
  `018f0000-0000-7000-8000-${String(ordinal).padStart(12, '0')}`
);
const entryId = (ordinal: number) => (
  `entry_018f0000-0000-7000-8000-${String(ordinal).padStart(12, '0')}`
);

type ReleaseFixture = Readonly<{
  packageId: string;
  url: string;
  bytes: Uint8Array;
}>;

type RegistryFixture = Readonly<{
  handle: WorkshopRegistrySnapshotHandle;
  releases: readonly ReleaseFixture[];
}>;

async function registryFixture(
  count: number,
  yankedIndexes: ReadonlySet<number> = new Set(),
  readmeLengths: ReadonlyMap<number, number> = new Map(),
): Promise<RegistryFixture> {
  const releases: ReleaseFixture[] = [];
  const packages = [];
  for (let index = 0; index < count; index += 1) {
    const suffix = String(index).padStart(2, '0');
    const packageId = `mod:${publisherId}.consumer_${suffix}`;
    const currentEntryId = entryId(index + 1);
    const artifactSha256 = sha(index + 1);
    const document = releaseDocumentWireSchemaV1.parse({
      schemaVersion: 1,
      package: {
        type: 'mod',
        id: packageId,
        name: `${publisherId}.consumer_${suffix}`,
        version,
        displayName: `Consumer ${suffix}`,
        publisherId,
      },
      summary: `Consumer summary ${suffix}`,
      tags: ['story'],
      artifact: {
        sha256: artifactSha256,
        byteLength: 2_048,
        mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
      },
      dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
      conflicts: {},
      entries: {
        [currentEntryId]: {
          type: 'regex',
          defaultEnabled: true,
          content: {
            id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
            scriptName: `Consumer ${suffix}`,
            disabled: false,
            runOnEdit: false,
            findRegex: `consumer-${suffix}`,
            trimStrings: [],
            replaceString: 'verified',
            placement: [1],
            substituteRegex: 0,
            minDepth: null,
            maxDepth: null,
            markdownOnly: false,
            promptOnly: false,
          },
        },
      },
      ordering: {
        worldbookOrder: [],
        regexOrder: [currentEntryId],
        styleOrder: [],
      },
      readme: `# Consumer ${suffix}${'x'.repeat(readmeLengths.get(index) ?? 0)}`,
      styles: {},
      assets: {},
    });
    const identity = await identifyReleaseDocument(document);
    const pathname =
      `packages/${recordId(index + 1)}/releases/${version}`
      + '/release-document.json';
    const availability = yankedIndexes.has(index) ? 'yanked' : 'available';
    packages.push({
      packageId,
      type: 'mod' as const,
      availability: 'available' as const,
      publisher: {
        publisherId,
        currentDisplayName: 'Consumer publisher',
        currentAvatarUrl: null,
      },
      releases: [regexIndexRelease(document, availability, '2026-07-20T00:00:00.000Z', {
        pathname, sha256: identity.sha256, byteLength: identity.byteLength,
      })],
    });
    releases.push({
      packageId,
      url: `${contentBaseUrl}${pathname}`,
      bytes: identity.bytes,
    });
  }
  const index = decodeRegistryIndexWire({
    schemaVersion: 1,
    cardManifests: [],
    packages,
  });
  const handle = snapshotHandle(index, '1', 'f'.repeat(64), new Uint8Array([1]), new Uint8Array([2]));
  return { handle, releases };
}

function exactJsonResponse(bytes: Uint8Array): Response {
  return new Response(Uint8Array.from(bytes).buffer, {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-length': String(bytes.byteLength),
    },
  });
}

function fixtureFetch(
  fixture: RegistryFixture,
): ReturnType<typeof vi.fn<WorkshopConsumerReleaseDocumentFetch>> {
  const byUrl = new Map(fixture.releases.map((release) => [
    release.url,
    release.bytes,
  ]));
  return vi.fn(async (input) => {
    const url = input.toString();
    const bytes = byUrl.get(url);
    if (!bytes) return new Response(null, { status: 404 });
    return exactJsonResponse(bytes);
  });
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await nativeSubtleForTest().digest(
    'SHA-256',
    Uint8Array.from(bytes),
  );
  return [...new Uint8Array(digest)]
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('');
}

function handleWithReleaseLocator(
  fixture: RegistryFixture,
  sha256: string,
  byteLength: number,
): WorkshopRegistrySnapshotHandle {
  const index: RegistryIndex = {
    ...fixture.handle.index,
    packages: fixture.handle.index.packages.map((workshopPackage) => (
      workshopPackage.availability === 'withdrawn'
        ? workshopPackage
        : {
            ...workshopPackage,
            releases: workshopPackage.releases.map((release) => ({
              ...release,
              releaseDocument: {
                ...release.releaseDocument,
                sha256,
                byteLength,
              },
            })),
          }
    )),
  };
  return Object.freeze({ ...fixture.handle, index });
}

describe('Workshop consumer ReleaseDocument session', () => {
  it('singleflights one exact pinned locator and preserves authenticated fetch', async () => {
    const fixture = await registryFixture(1);
    const response = deferred<Response>();
    const fetchDocument = vi.fn<WorkshopConsumerReleaseDocumentFetch>(
      async () => response.promise,
    );
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle,
      fetch: fetchDocument,
      now: () => createdAt + 1,
    });

    const first = session.open(fixture.releases[0].packageId, version);
    const second = session.open(fixture.releases[0].packageId, version);
    expect(fetchDocument).toHaveBeenCalledTimes(1);
    expect(fetchDocument).toHaveBeenCalledWith(
      fixture.releases[0].url,
      expect.objectContaining({
        method: 'GET',
        credentials: 'omit',
        redirect: 'error',
        cache: 'force-cache',
        headers: { Accept: 'application/json' },
        signal: expect.any(AbortSignal),
      }),
    );

    response.resolve(exactJsonResponse(fixture.releases[0].bytes));
    const [firstOverview, secondOverview] = await Promise.all([first, second]);
    expect(firstOverview).toBe(secondOverview);
    expect(firstOverview).toMatchObject({
      packageId: fixture.releases[0].packageId,
      version,
      availability: 'available',
    });
    await expect(session.query(
      fixture.releases[0].packageId,
      version,
      { kind: 'entries', offset: 0 },
    )).resolves.toMatchObject({
      kind: 'entries',
      projection: { totalCount: 1 },
    });
  });

  it('searches verified entry labels through the existing document cache', async () => {
    const fixture = await registryFixture(1);
    const release = fixture.releases[0];
    const fetchDocument = vi.fn(async () => exactJsonResponse(release.bytes));
    const session = createWorkshopConsumerReleaseContentSession({ handle: fixture.handle, fetch: fetchDocument, now: () => createdAt + 1 });
    const signal = new AbortController().signal;
    expect(await session.matchesEntries(release.packageId, version, 'CONSUMER', signal)).toBe(true);
    expect(await session.matchesEntries(release.packageId, version, 'verified', signal)).toBe(false);
    expect(fetchDocument).toHaveBeenCalledTimes(1);
    session.dispose();
    await expect(session.matchesEntries(release.packageId, version, 'CONSUMER', signal)).rejects.toThrow();
  });

  it('shares a public transfer with Preview while keeping the browser verifier’s buffer attached', async () => {
    const { handle, releases } = await registryFixture(1);
    const release = releases[0]!;
    const response = deferred<Response>();
    const fetch = vi.fn(async () => response.promise);
    const session = createWorkshopConsumerReleaseContentSession({ handle, fetch, now: () => createdAt + 1 });
    const preview = readWorkshopAuthenticatedExactResourceBytes(
      { url: release.url, byteLength: release.bytes.byteLength },
      { fetch, signal: new AbortController().signal },
    );
    const opened = session.open(release.packageId, version);
    response.resolve(exactJsonResponse(release.bytes));
    const bytes = await preview;
    expect(structuredClone(bytes, { transfer: [bytes.buffer] })).toEqual(release.bytes);
    await expect(opened).resolves.toMatchObject({ packageId: release.packageId });
    expect(fetch).toHaveBeenCalledOnce();
    session.dispose();
  });

  it.each([200, 503])('hands an in-flight document to a replacement search and cancels the old one on HTTP %d', async status => {
    const fixture = await registryFixture(1);
    const release = fixture.releases[0]!;
    const response = deferred<Response>();
    const fetch = vi.fn(async () => response.promise);
    const session = createWorkshopConsumerReleaseContentSession({ handle: fixture.handle, fetch, now: () => createdAt + 1 });
    const previous = new AbortController();
    const superseded = session.matchesEntries(release.packageId, version, 'other', previous.signal);
    previous.abort();
    const current = session.matchesEntries(release.packageId, version, 'Consumer', new AbortController().signal);
    const old = expect(superseded).rejects.toBeInstanceOf(WorkshopConsumerReleaseContentCancelledError);
    const result = status === 200
      ? expect(current).resolves.toBe(true)
      : expect(current).rejects.toMatchObject({ reason: 'http-status' });
    response.resolve(status === 200 ? exactJsonResponse(release.bytes) : new Response(null, { status }));
    await Promise.all([old, result]);
    expect(fetch).toHaveBeenCalledOnce();
    session.dispose();
  });

  it('lets one singleflight consumer abort without cancelling the other', async () => {
    const fixture = await registryFixture(1);
    const response = deferred<Response>();
    const fetchDocument = vi.fn<WorkshopConsumerReleaseDocumentFetch>(
      async () => response.promise,
    );
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle,
      fetch: fetchDocument,
      now: () => createdAt + 1,
    });
    const firstController = new AbortController();
    const secondController = new AbortController();
    const first = session.open(fixture.releases[0].packageId, version, {
      signal: firstController.signal,
    });
    const second = session.open(fixture.releases[0].packageId, version, {
      signal: secondController.signal,
    });

    firstController.abort();
    await expect(first).rejects.toBeInstanceOf(
      WorkshopConsumerReleaseContentCancelledError,
    );
    response.resolve(exactJsonResponse(fixture.releases[0].bytes));
    await expect(second).resolves.toMatchObject({
      packageId: fixture.releases[0].packageId,
    });
    expect(fetchDocument).toHaveBeenCalledTimes(1);
  });

  it('aborts the shared fetch only after its final consumer leaves, then retries', async () => {
    const fixture = await registryFixture(1);
    let underlyingSignal: AbortSignal | undefined;
    const fetchDocument = vi.fn<WorkshopConsumerReleaseDocumentFetch>()
      .mockImplementationOnce(async (_input, init) => {
        underlyingSignal = init?.signal ?? undefined;
        return new Promise<Response>((_resolve, reject) => {
          underlyingSignal?.addEventListener(
            'abort',
            () => reject(new DOMException('aborted', 'AbortError')),
            { once: true },
          );
        });
      })
      .mockResolvedValueOnce(exactJsonResponse(fixture.releases[0].bytes));
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle,
      fetch: fetchDocument,
      now: () => createdAt + 1,
    });
    const firstController = new AbortController();
    const secondController = new AbortController();
    const first = session.open(fixture.releases[0].packageId, version, {
      signal: firstController.signal,
    });
    const second = session.open(fixture.releases[0].packageId, version, {
      signal: secondController.signal,
    });

    firstController.abort();
    await expect(first).rejects.toBeInstanceOf(
      WorkshopConsumerReleaseContentCancelledError,
    );
    expect(underlyingSignal?.aborted).toBe(false);
    secondController.abort();
    await expect(second).rejects.toBeInstanceOf(
      WorkshopConsumerReleaseContentCancelledError,
    );
    expect(underlyingSignal?.aborted).toBe(true);

    await expect(session.open(
      fixture.releases[0].packageId,
      version,
    )).resolves.toMatchObject({
      packageId: fixture.releases[0].packageId,
    });
    expect(fetchDocument).toHaveBeenCalledTimes(2);
    expect(reportWorkshopClientFailure).not.toHaveBeenCalled();
  });

  it('rejects tampered bytes without caching and retries valid bytes', async () => {
    const fixture = await registryFixture(1);
    const tampered = Uint8Array.from(fixture.releases[0].bytes);
    tampered[tampered.byteLength - 2] ^= 1;
    const fetchDocument = vi.fn<WorkshopConsumerReleaseDocumentFetch>()
      .mockResolvedValueOnce(exactJsonResponse(tampered))
      .mockResolvedValueOnce(exactJsonResponse(fixture.releases[0].bytes));
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle,
      fetch: fetchDocument,
      now: () => createdAt + 1,
    });

    await expect(session.open(
      fixture.releases[0].packageId,
      version,
    )).rejects.toMatchObject({
      workerCode: 'RELEASE_DOCUMENT_INVALID', reason: 'RELEASE_DOCUMENT_VERIFICATION_FAILED', stage: 'verify',
    });
    await expect(session.query(
      fixture.releases[0].packageId,
      version,
      { kind: 'entries', offset: 0 },
    )).rejects.toMatchObject({ workerCode: 'CONTENT_NOT_LOADED' });
    await expect(session.open(
      fixture.releases[0].packageId,
      version,
    )).resolves.toMatchObject({
      packageId: fixture.releases[0].packageId,
    });
    expect(fetchDocument).toHaveBeenCalledTimes(2);
  });

  it('rejects authenticated unknown schemas and mismatched release facts', async () => {
    const fixture = await registryFixture(1);
    const unknownSchema = new TextEncoder().encode('{"schemaVersion":99}');
    const schemaHandle = handleWithReleaseLocator(
      fixture,
      await sha256Hex(unknownSchema),
      unknownSchema.byteLength,
    );
    const schemaSession = createWorkshopConsumerReleaseContentSession({
      handle: schemaHandle,
      fetch: async () => exactJsonResponse(unknownSchema),
      now: () => createdAt + 1,
    });
    await expect(schemaSession.open(
      fixture.releases[0].packageId,
      version,
    )).rejects.toMatchObject({ workerCode: 'RELEASE_DOCUMENT_INVALID' });
    await expect(schemaSession.query(
      fixture.releases[0].packageId,
      version,
      { kind: 'entries', offset: 0 },
    )).rejects.toMatchObject({ workerCode: 'CONTENT_NOT_LOADED' });

    const decoded = releaseDocumentWireSchemaV1.parse(JSON.parse(
      new TextDecoder().decode(fixture.releases[0].bytes),
    ));
    const mismatchedIdentity = await identifyReleaseDocument({
      ...decoded,
      summary: 'Authenticated bytes with mismatched duplicated Index facts',
    });
    const identityHandle = handleWithReleaseLocator(
      fixture,
      mismatchedIdentity.sha256,
      mismatchedIdentity.byteLength,
    );
    const identitySession = createWorkshopConsumerReleaseContentSession({
      handle: identityHandle,
      fetch: async () => exactJsonResponse(mismatchedIdentity.bytes),
      now: () => createdAt + 1,
    });
    await expect(identitySession.open(
      fixture.releases[0].packageId,
      version,
    )).rejects.toMatchObject({ workerCode: 'RELEASE_DOCUMENT_INVALID' });
    await expect(identitySession.query(
      fixture.releases[0].packageId,
      version,
      { kind: 'entries', offset: 0 },
    )).rejects.toMatchObject({ workerCode: 'CONTENT_NOT_LOADED' });
  });

  it('keeps cached content readable after expiry and rejects uncached fetches', async () => {
    const fixture = await registryFixture(2);
    let now = expiresAt - 60_000;
    const fetchDocument = fixtureFetch(fixture);
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle,
      fetch: fetchDocument,
      now: () => now,
    });
    await session.open(fixture.releases[0].packageId, version);
    const aborted = new AbortController();
    aborted.abort();
    await expect(session.open(
      fixture.releases[0].packageId,
      version,
      { signal: aborted.signal },
    )).rejects.toBeInstanceOf(
      WorkshopConsumerReleaseContentCancelledError,
    );

    now = expiresAt;
    await expect(session.open(
      fixture.releases[0].packageId,
      version,
    )).resolves.toMatchObject({
      packageId: fixture.releases[0].packageId,
    });
    await expect(session.query(
      fixture.releases[0].packageId,
      version,
      { kind: 'readme', offset: 0 },
    )).resolves.toMatchObject({ kind: 'readme' });
    await expect(session.open(
      fixture.releases[1].packageId,
      version,
    )).rejects.toMatchObject({ workerCode: 'SNAPSHOT_EXPIRED' });
    expect(fetchDocument).toHaveBeenCalledTimes(1);
  });

  it('does not commit an in-flight document that reaches signed expiry', async () => {
    const fixture = await registryFixture(1);
    let now = expiresAt - 60_000;
    const response = deferred<Response>();
    const fetchDocument = vi.fn<WorkshopConsumerReleaseDocumentFetch>(
      async () => response.promise,
    );
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle,
      fetch: fetchDocument,
      now: () => now,
    });
    const opening = session.open(fixture.releases[0].packageId, version);

    now = expiresAt;
    response.resolve(exactJsonResponse(fixture.releases[0].bytes));
    await expect(opening).rejects.toMatchObject({
      workerCode: 'SNAPSHOT_EXPIRED',
    });
    await expect(session.query(
      fixture.releases[0].packageId,
      version,
      { kind: 'entries', offset: 0 },
    )).rejects.toMatchObject({ workerCode: 'CONTENT_NOT_LOADED' });
  });

  it('aborts a hung fetch at exact signed expiry with the expiry state', async () => {
    const clock = virtualClock();
    const fixture = await registryFixture(1);
    let now = expiresAt - 1_000;
    const fetchDocument = vi.fn<WorkshopConsumerReleaseDocumentFetch>(
      async (_input, init) => new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => reject(new DOMException('aborted', 'AbortError')),
          { once: true },
        );
      }),
    );
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle,
      fetch: fetchDocument,
      now: () => now,
      runner: clock.runner,
    });
    const opening = session.open(fixture.releases[0].packageId, version);
    const expired = expect(opening).rejects.toMatchObject({
      workerCode: 'SNAPSHOT_EXPIRED',
    });

    now = expiresAt;
    await clock.advance(1_000);
    await expired;
    expect(fetchDocument).toHaveBeenCalledTimes(1);
    await expect(session.query(
      fixture.releases[0].packageId,
      version,
      { kind: 'entries', offset: 0 },
    )).rejects.toMatchObject({ workerCode: 'CONTENT_NOT_LOADED' });
  });

  it('releases a stalled slot at 30 seconds and retries the failed fetch', async () => {
    const clock = virtualClock();
    const fixture = await registryFixture(1);
    const fetchDocument = vi.fn<WorkshopConsumerReleaseDocumentFetch>()
      .mockImplementationOnce(async (_input, init) => (
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('aborted', 'AbortError')),
            { once: true },
          );
        })
      ))
      .mockResolvedValueOnce(exactJsonResponse(fixture.releases[0].bytes));
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle,
      fetch: fetchDocument,
      now: () => createdAt + 1,
      runner: clock.runner,
    });
    const first = session.open(fixture.releases[0].packageId, version);
    let settled = false;
    void first.then(() => { settled = true; }, () => { settled = true; });

    await clock.advance(RELEASE_DOCUMENT_DEADLINE_MS - 1);
    expect(settled).toBe(false);
    await clock.advance(1);
    await expect(first).rejects.toMatchObject({
      workerCode: 'RELEASE_DOCUMENT_INVALID', reason: 'RELEASE_DOCUMENT_DEADLINE_EXCEEDED', stage: 'fetch',
      diagnostic: {
        documentBytes: fixture.releases[0].bytes.byteLength,
        pendingDocumentCount: 1, cachedDocumentCount: 0,
        deadlineMs: RELEASE_DOCUMENT_DEADLINE_MS,
      },
    });
    expect(reportWorkshopClientFailure).toHaveBeenCalledTimes(1);
    await expect(session.open(
      fixture.releases[0].packageId,
      version,
    )).resolves.toMatchObject({
      packageId: fixture.releases[0].packageId,
    });
    expect(fetchDocument).toHaveBeenCalledTimes(2);
  });

  it('reports one shared failure with the original transport cause and known workload', async () => {
    const fixture = await registryFixture(1);
    const workshopPackage = fixture.handle.index.packages[0];
    if (workshopPackage.availability !== 'available') throw new Error('Expected available package fixture');
    workshopPackage.releases[0].counts.openingPresets = 3;
    const transport = new TypeError('Network connection lost');
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle,
      fetch: async () => { throw transport; },
      now: () => createdAt + 1,
    });
    const results = await Promise.allSettled([
      session.open(fixture.releases[0].packageId, version),
      session.open(fixture.releases[0].packageId, version),
    ]);
    expect(results[0]).toMatchObject({ status: 'rejected', reason: {
      reason: 'request-failed', stage: 'fetch',
      cause: { cause: { component: 'registry_release_document', cause: transport } },
      diagnostic: {
        packageId: fixture.releases[0].packageId, version,
        documentBytes: fixture.releases[0].bytes.byteLength,
        entryCount: 1, styleCount: 0, assetCount: 0,
        worldbookEntryCount: 0, characterEntryCount: 0, regexEntryCount: 1, openingPresetCount: 3,
        pendingDocumentCount: 1, pendingBytes: fixture.releases[0].bytes.byteLength,
        cachedDocumentCount: 0, cachedBytes: 0,
      },
    } });
    expect(reportWorkshopClientFailure).toHaveBeenCalledTimes(1);
    expect(reportWorkshopClientFailure).toHaveBeenCalledWith(
      expect.objectContaining({ workerCode: 'RELEASE_DOCUMENT_INVALID' }),
      { subsystem: 'registry', operation: 'load_release_document' },
    );
  });

  it('reads both available and yanked exact releases from the pinned Index', async () => {
    const fixture = await registryFixture(2, new Set([1]));
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle,
      fetch: fixtureFetch(fixture),
      now: () => createdAt + 1,
    });

    await expect(session.open(
      fixture.releases[0].packageId,
      version,
    )).resolves.toMatchObject({ availability: 'available' });
    await expect(session.open(
      fixture.releases[1].packageId,
      version,
    )).resolves.toMatchObject({ availability: 'yanked' });
  });

  it('reserves six maximal documents within the byte budget and refuses a seventh', async () => {
    const fixture = await registryFixture(7);
    // Six maximal documents exceed the former 64 MiB budget but fit the shared ceiling.
    const documentCap = RELEASE_DOCUMENT_MAX_CANONICAL_BYTES;
    const largeIndex: RegistryIndex = {
      ...fixture.handle.index,
      packages: fixture.handle.index.packages.map((workshopPackage) => (
        workshopPackage.availability === 'withdrawn'
          ? workshopPackage
          : {
              ...workshopPackage,
              releases: workshopPackage.releases.map((release) => ({
                ...release,
                releaseDocument: {
                  ...release.releaseDocument,
                  byteLength: documentCap,
                },
              })),
            }
      )),
    };
    const largeHandle: WorkshopRegistrySnapshotHandle = Object.freeze({
      ...fixture.handle,
      index: largeIndex,
    });
    const fetchDocument = vi.fn<WorkshopConsumerReleaseDocumentFetch>(
      async (_input, init) => new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => reject(new DOMException('aborted', 'AbortError')),
          { once: true },
        );
      }),
    );
    const session = createWorkshopConsumerReleaseContentSession({
      handle: largeHandle,
      fetch: fetchDocument,
      now: () => createdAt + 1,
    });
    // All six valid reservations fit; the separate concurrency limit rejects the seventh.
    const controllers = Array.from({ length: 6 }, () => new AbortController());
    const opening = fixture.releases.slice(0, 6).map((release, index) => (
      session.open(release.packageId, version, {
        signal: controllers[index].signal,
      })
    ));

    await expect(session.open(
      fixture.releases[6].packageId,
      version,
    )).rejects.toMatchObject({
      workerCode: 'CLIENT_PROFILE_LIMIT_EXCEEDED',
    });
    expect(6 * documentCap).toBeLessThanOrEqual(REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES);
    expect(fetchDocument).toHaveBeenCalledTimes(6);
    controllers.forEach((controller) => controller.abort());
    await Promise.allSettled(opening);

  });

  it('evicts cached search text and LRU documents before exceeding the shared byte budget', async () => {
    const documentCap = RELEASE_DOCUMENT_MAX_CANONICAL_BYTES;
    const fixture = await registryFixture(
      10,
      new Set(),
      new Map(Array.from({ length: 4 }, (_, index) => [index, 16 * 1_024 * 1_024])),
    );
    const cachedIds = new Set(fixture.releases.slice(0, 4).map(({ packageId }) => packageId));
    const reservedIndex: RegistryIndex = {
      ...fixture.handle.index,
      packages: fixture.handle.index.packages.map((workshopPackage) => (
        workshopPackage.availability === 'withdrawn'
          ? workshopPackage
          : {
              ...workshopPackage,
              releases: workshopPackage.releases.map((release) => ({
                ...release,
                releaseDocument: cachedIds.has(workshopPackage.packageId)
                  ? release.releaseDocument
                  : { ...release.releaseDocument, byteLength: documentCap },
              })),
            }
      )),
    };
    const handle: WorkshopRegistrySnapshotHandle = Object.freeze({
      ...fixture.handle,
      index: reservedIndex,
    });
    const controllers = Array.from({ length: 6 }, () => new AbortController());
    const fetchDocument = vi.fn<WorkshopConsumerReleaseDocumentFetch>(
      async (input, init) => {
        const cached = fixture.releases.slice(0, 4).find(({ url }) => url === input.toString());
        if (cached) return exactJsonResponse(cached.bytes);
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('aborted', 'AbortError')),
            { once: true },
          );
        });
      },
    );
    const session = createWorkshopConsumerReleaseContentSession({
      handle,
      fetch: fetchDocument,
      now: () => createdAt + 1,
    });
    for (const release of fixture.releases.slice(0, 4)) await session.open(release.packageId, version);
    const search = () => session.matchesEntries(fixture.releases[0]!.packageId, version, 'Consumer', new AbortController().signal);
    await expect(search()).resolves.toBe(true);
    const pending = fixture.releases.slice(4, 9).map((release, index) => (
      session.open(release.packageId, version, { signal: controllers[index].signal })
    ));
    await expect(session.query(fixture.releases[0].packageId, version, { kind: 'entries', offset: 0 }))
      .resolves.toBeDefined();
    // Touch another document so the first remains the LRU when the sixth reservation arrives.
    for (const release of fixture.releases.slice(1, 4)) {
      await session.query(release.packageId, version, { kind: 'entries', offset: 0 });
    }
    pending.push(session.open(fixture.releases[9].packageId, version, { signal: controllers[5].signal }));
    await expect(session.query(
      fixture.releases[0].packageId,
      version,
      { kind: 'entries', offset: 0 },
    )).rejects.toMatchObject({ workerCode: 'CONTENT_NOT_LOADED' });
    await expect(session.query(fixture.releases[1].packageId, version, { kind: 'entries', offset: 0 }))
      .resolves.toBeDefined();
    expect(fetchDocument).toHaveBeenCalledTimes(10);
    controllers.forEach((controller) => controller.abort());
    await Promise.allSettled(pending);
    // A search must reacquire what the reservation displaced.
    await expect(search()).resolves.toBe(true);
    expect(fetchDocument).toHaveBeenCalledTimes(11);
  });

  it('uses a four-document LRU and clears active work on disposal', async () => {
    const fixture = await registryFixture(5);
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle,
      fetch: fixtureFetch(fixture),
      now: () => createdAt + 1,
    });
    for (const release of fixture.releases) {
      await session.open(release.packageId, version);
    }
    await expect(session.query(
      fixture.releases[0].packageId,
      version,
      { kind: 'entries', offset: 0 },
    )).rejects.toMatchObject({ workerCode: 'CONTENT_NOT_LOADED' });
    await expect(session.query(
      fixture.releases[4].packageId,
      version,
      { kind: 'entries', offset: 0 },
    )).resolves.toMatchObject({ kind: 'entries' });

    const pendingFixture = await registryFixture(1);
    let capturedSignal: AbortSignal | undefined;
    const pendingSession = createWorkshopConsumerReleaseContentSession({
      handle: pendingFixture.handle,
      fetch: async (_input, init) => {
        capturedSignal = init?.signal ?? undefined;
        return new Promise<Response>((_resolve, reject) => {
          capturedSignal?.addEventListener(
            'abort',
            () => reject(new DOMException('aborted', 'AbortError')),
            { once: true },
          );
        });
      },
      now: () => createdAt + 1,
    });
    const opening = pendingSession.open(
      pendingFixture.releases[0].packageId,
      version,
    );
    pendingSession.dispose();
    expect(capturedSignal?.aborted).toBe(true);
    await expect(opening).rejects.toBeInstanceOf(
      WorkshopConsumerReleaseContentCancelledError,
    );
  });

  it('touches a queried document before selecting the next LRU victim', async () => {
    const fixture = await registryFixture(5);
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle,
      fetch: fixtureFetch(fixture),
      now: () => createdAt + 1,
    });
    for (const release of fixture.releases.slice(0, 4)) {
      await session.open(release.packageId, version);
    }
    await session.query(
      fixture.releases[0].packageId,
      version,
      { kind: 'entries', offset: 0 },
    );
    await session.open(fixture.releases[4].packageId, version);

    await expect(session.query(
      fixture.releases[0].packageId,
      version,
      { kind: 'entries', offset: 0 },
    )).resolves.toMatchObject({ kind: 'entries' });
    await expect(session.query(
      fixture.releases[1].packageId,
      version,
      { kind: 'entries', offset: 0 },
    )).rejects.toMatchObject({ workerCode: 'CONTENT_NOT_LOADED' });
  });
});


it('reads opening details from the verified cached release without confusing runtime entry IDs', async () => {
  const fixture = await registryFixture(1);
  const release = fixture.releases[0];
  const document = decodeReleaseDocumentWire(JSON.parse(new TextDecoder().decode(release.bytes)));
  const sharedId = entryId(1);
  document.openingPresets = {
    [sharedId]: { displayName: '狐族开局', scope: 'partial', values: { protagonist: { race: '狐族' } } },
  };
  document.ordering.openingPresetOrder = [sharedId];
  // Presets need entry-content 2; the signed document states no entry operations.
  const identity = await identifyReleaseDocument(encodeReleaseDocumentWireAt(3, { ...document, contentVersion: 2 }));
  const pinned = handleWithReleaseLocator(fixture, identity.sha256, identity.byteLength);
  const handle = { ...pinned, index: { ...pinned.index, packages: pinned.index.packages.map((pkg) => (
    pkg.availability === 'withdrawn' ? pkg : { ...pkg, releases: pkg.releases.map((item) => ({ ...item, counts: { ...item.counts, openingPresets: 1 } })) }
  )) } };
  const fetchDocument = vi.fn<WorkshopConsumerReleaseDocumentFetch>(async () => exactJsonResponse(identity.bytes));
  const session = createWorkshopConsumerReleaseContentSession({ handle, fetch: fetchDocument, now: () => createdAt + 1 });
  try {
    await expect(session.open(release.packageId, version)).resolves.toMatchObject({ openingPresets: [{ entryId: sharedId, displayName: '狐族开局' }] });
    await expect(session.query(release.packageId, version, { kind: 'entry-detail', entryId: sharedId, offset: 0, collection: 'opening-presets' })).resolves.toMatchObject({
      projection: { presentation: 'opening-preset', preset: document.openingPresets[sharedId] },
    });
    await expect(session.query(release.packageId, version, { kind: 'entry-detail', entryId: sharedId, offset: 0 })).resolves.toMatchObject({
      projection: { presentation: 'source', kind: 'regex' },
    });
    expect(fetchDocument).toHaveBeenCalledTimes(1);
  } finally { session.dispose(); }
});

it('loads a release that only changes existing entries as installable runtime content', async () => {
  const fixture = await registryFixture(1);
  const release = fixture.releases[0];
  const original = decodeReleaseDocumentWire(JSON.parse(new TextDecoder().decode(release.bytes)));
  const replacementId = entryId(9);
  const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.workshop_character_injection' };
  const patch = [{ op: 'replace' as const, path: '/findRegex', value: 'patched-find-body' }];
  // The one Regex entry becomes a change to a core entry: no addition is left.
  const document = {
    ...original,
    contentVersion: 4 as const,
    entries: { [replacementId]: { type: 'regex' as const, operation: 'replace' as const, target, patch } },
    ordering: { ...original.ordering, regexOrder: [] },
  };
  const identity = await identifyReleaseDocument(encodeReleaseDocumentWireAt(3, document));
  const handle = handleWithReleaseLocator(fixture, identity.sha256, identity.byteLength);
  const [indexPackage] = handle.index.packages;
  if (indexPackage?.availability !== 'available') throw new TypeError('Expected an available package');
  // Index counts restate both operations, so the release is still a runtime candidate.
  expect(indexPackage.releases[0]!.counts.regexEntries).toBe(1);
  expect(registryReleaseRuntimeEntryCount(indexPackage.releases[0]!.counts)).toBe(1);

  const session = createWorkshopConsumerReleaseContentSession({
    handle,
    fetch: vi.fn<WorkshopConsumerReleaseDocumentFetch>(async () => exactJsonResponse(identity.bytes)),
    now: () => createdAt + 1,
  });
  try {
    await expect(session.open(release.packageId, version)).resolves.toMatchObject({
      entries: {
        items: [{ entryId: replacementId, kind: 'regex', operation: 'replace', target, label: target.entryId }],
        totalCount: 1,
        truncated: false,
      },
    });
    await expect(session.query(release.packageId, version, { kind: 'entry-detail', entryId: replacementId, offset: 0 }))
      .resolves.toMatchObject({ projection: { presentation: 'source', operation: 'replace', target } });
    const signal = new AbortController().signal;
    await expect(session.matchesEntries(release.packageId, version, 'character_injection', signal)).resolves.toBe(true);
    await expect(session.matchesEntries(release.packageId, version, 'patched-find-body', signal)).resolves.toBe(false);
  } finally { session.dispose(); }
});

describe('search completion and cache eviction', () => {
  it('returns every verified search result when six simultaneous loads exceed the four-document LRU', async () => {
    const fixture = await registryFixture(6);
    const digest = nativeSubtleForTest().digest.bind(nativeSubtleForTest());
    const completions: (() => void)[] = [];
    const digestSpy = vi.spyOn(nativeSubtleForTest(), 'digest').mockImplementation(async (...args) => {
      const result = await digest(...args);
      return new Promise<ArrayBuffer>(resolve => {
        completions.push(() => resolve(result));
        if (completions.length === 6) completions.forEach(complete => complete());
      });
    });
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle, now: () => createdAt + 1,
      fetch: async (url) => exactJsonResponse(fixture.releases.find(release => release.url === String(url))!.bytes),
    });
    try {
      expect(await Promise.all(fixture.releases.map(release => session.matchesEntries(release.packageId, version, 'CONSUMER', new AbortController().signal)))).toEqual(Array(6).fill(true));
    } finally { digestSpy.mockRestore(); session.dispose(); }
  });
});

describe('entry search reads', () => {
  const signal = new AbortController().signal;

  async function searchSession(count: number) {
    const fixture = await registryFixture(count);
    const fetchDocument = fixtureFetch(fixture);
    const session = createWorkshopConsumerReleaseContentSession({
      handle: fixture.handle, fetch: fetchDocument, now: () => createdAt + 1,
    });
    const search = async (query: string) => {
      const found: boolean[] = [];
      for (const { packageId } of fixture.releases) {
        found.push(await session.matchesEntries(packageId, version, query, signal));
      }
      return found;
    };
    return { ...fixture, fetchDocument, session, search };
  }

  it('reads and verifies each document once for any number of queries', async () => {
    const { fetchDocument, session, search } = await searchSession(6);
    const digest = vi.spyOn(nativeSubtleForTest(), 'digest');
    try {
      await expect(search('CONSUMER')).resolves.toEqual(Array(6).fill(true));
      const digests = digest.mock.calls.length;
      await expect(search('consumer 03')).resolves.toEqual([false, false, false, true, false, false]);
      expect(fetchDocument).toHaveBeenCalledTimes(6);
      expect(digest).toHaveBeenCalledTimes(digests);
    } finally { digest.mockRestore(); session.dispose(); }
  });

  it('leaves the document the reader opened in the cache', async () => {
    const { releases, session, search } = await searchSession(6);
    try {
      await session.open(releases[0]!.packageId, version);
      await search('CONSUMER');
      await expect(session.query(releases[0]!.packageId, version, { kind: 'entries', offset: 0 }))
        .resolves.toMatchObject({ projection: { totalCount: 1 } });
    } finally { session.dispose(); }
  });

  it('opens a document whose read a search started', async () => {
    const { releases: [release], fetchDocument, session } = await searchSession(1);
    try {
      const [found, overview] = await Promise.all([
        session.matchesEntries(release!.packageId, version, 'CONSUMER', signal),
        session.open(release!.packageId, version),
      ]);
      expect(found).toBe(true);
      expect(overview).toMatchObject({ packageId: release!.packageId, entries: { totalCount: 1 } });
      await expect(session.query(release!.packageId, version, { kind: 'readme', offset: 0 }))
        .resolves.toMatchObject({ kind: 'readme' });
      expect(fetchDocument).toHaveBeenCalledTimes(1);
    } finally { session.dispose(); }
  });

  it('reads a document again after its read failed', async () => {
    const { releases: [release], fetchDocument, session } = await searchSession(1);
    fetchDocument.mockRejectedValueOnce(new TypeError('Network connection lost'));
    try {
      await expect(session.matchesEntries(release!.packageId, version, 'CONSUMER', signal))
        .rejects.toMatchObject({ workerCode: 'RELEASE_DOCUMENT_INVALID', stage: 'fetch' });
      await expect(session.matchesEntries(release!.packageId, version, 'CONSUMER', signal)).resolves.toBe(true);
      expect(fetchDocument).toHaveBeenCalledTimes(2);
    } finally { session.dispose(); }
  });

  it('fails only the openers of a document it cannot present, with one report', async () => {
    const { releases: [release], session } = await searchSession(1);
    projection.failure = new TypeError('Projection failed');
    try {
      const [found, ...openings] = await Promise.allSettled([
        session.matchesEntries(release!.packageId, version, 'CONSUMER', signal),
        session.open(release!.packageId, version),
        session.open(release!.packageId, version),
      ]);
      expect(found).toEqual({ status: 'fulfilled', value: true });
      for (const opening of openings) {
        expect(opening).toMatchObject({ status: 'rejected', reason: {
          workerCode: 'RELEASE_DOCUMENT_INVALID', stage: 'project', reason: 'RELEASE_DOCUMENT_PROJECTION_FAILED', cause: projection.failure,
        } });
      }
      expect(reportWorkshopClientFailure).toHaveBeenCalledTimes(1);
    } finally { projection.failure = null; session.dispose(); }
  });
});

describe('selected source paging', () => {
  const sharedId = entryId(1);
  const body = (release: number) => `release ${release} ${'中a😃'.repeat(20_000)}`;

  /** Six releases; the first two give the same entry ID different large sources. */
  async function largeSourceFixture() {
    const fixture = await registryFixture(6);
    const sources = new Map<string, string>();
    const locators = new Map<string, Readonly<{ sha256: string; byteLength: number; bytes: Uint8Array }>>();
    for (const [index, release] of fixture.releases.slice(0, 2).entries()) {
      const original = decodeReleaseDocumentWire(JSON.parse(new TextDecoder().decode(release.bytes)));
      const [entry] = Object.values(original.entries);
      if (!entry || entry.type !== 'regex' || !('content' in entry)) throw new TypeError('Expected a Regex addition');
      const content = { ...entry.content, replaceString: body(index) };
      const document = { ...original, entries: { [sharedId]: { ...entry, content } }, ordering: { ...original.ordering, regexOrder: [sharedId] } };
      const identity = await identifyReleaseDocument(encodeReleaseDocumentWireAt(3, document));
      sources.set(release.packageId, JSON.stringify(content, null, 2));
      locators.set(release.packageId, identity);
    }
    const handle: WorkshopRegistrySnapshotHandle = Object.freeze({
      ...fixture.handle,
      index: {
        ...fixture.handle.index,
        packages: fixture.handle.index.packages.map((workshopPackage) => {
          const locator = locators.get(workshopPackage.packageId);
          if (!locator || workshopPackage.availability === 'withdrawn') return workshopPackage;
          return { ...workshopPackage, releases: workshopPackage.releases.map((release) => ({
            ...release, releaseDocument: { ...release.releaseDocument, sha256: locator.sha256, byteLength: locator.byteLength },
          })) };
        }),
      },
    });
    const releases = fixture.releases.map((release) => ({ ...release, bytes: locators.get(release.packageId)?.bytes ?? release.bytes }));
    const session = createWorkshopConsumerReleaseContentSession({
      handle, fetch: fixtureFetch({ handle, releases }), now: () => createdAt + 1,
    });
    return { session, releases, sources };
  }

  async function sourcePage(
    session: ReturnType<typeof createWorkshopConsumerReleaseContentSession>,
    packageId: string,
    offset: number,
  ) {
    const result = await session.query(packageId, version, { kind: 'entry-detail', entryId: sharedId, offset });
    if (result.kind !== 'entry-detail' || result.projection.presentation !== 'source') throw new TypeError('Expected a source page');
    return result.projection.page;
  }

  it('formats one selected source once while paging forward and back', async () => {
    const { session, releases, sources } = await largeSourceFixture();
    try {
      const [first] = releases;
      await session.open(first!.packageId, version);
      sourceFormats.count = 0;
      const pages = [];
      for (let offset: number | null = 0; offset !== null; offset = pages.at(-1)!.nextOffset) {
        pages.push(await sourcePage(session, first!.packageId, offset));
      }
      expect(pages.length).toBeGreaterThan(2);
      expect(pages.map((page) => page.source).join('')).toBe(sources.get(first!.packageId));
      await expect(sourcePage(session, first!.packageId, pages[1]!.offset)).resolves.toEqual(pages[1]);
      expect(sourceFormats.count).toBe(1);
    } finally { session.dispose(); }
  });

  it('never reuses a source across releases with equal entry IDs or after eviction', async () => {
    const { session, releases, sources } = await largeSourceFixture();
    try {
      const [first, second] = releases;
      await session.open(first!.packageId, version);
      await session.open(second!.packageId, version);
      sourceFormats.count = 0;
      const firstPage = await sourcePage(session, first!.packageId, 0);
      const secondPage = await sourcePage(session, second!.packageId, 0);
      expect(sources.get(first!.packageId)!.startsWith(firstPage.source)).toBe(true);
      expect(sources.get(second!.packageId)!.startsWith(secondPage.source)).toBe(true);
      expect(firstPage.source).not.toBe(secondPage.source);
      // Selecting the first release again formats it again: only one source is kept.
      await expect(sourcePage(session, first!.packageId, 0)).resolves.toEqual(firstPage);
      expect(sourceFormats.count).toBe(3);

      // The four-document LRU evicts the first release with its source.
      for (const release of releases.slice(2)) await session.open(release.packageId, version);
      await expect(sourcePage(session, first!.packageId, 0)).rejects.toMatchObject({ workerCode: 'CONTENT_NOT_LOADED' });
      await session.open(first!.packageId, version);
      await expect(sourcePage(session, first!.packageId, 0)).resolves.toEqual(firstPage);
      expect(sourceFormats.count).toBe(4);
    } finally { session.dispose(); }
  });
});
