import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import { registryArtifactDownloadApiPath } from '@daoyuan/domain/registry/artifact-download';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestRunner } from '@daoyuan/effect-kit/testing';
import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { setWorkshopClientRemoteReporter } from '@daoyuan/workshop-observability/browser-reporter';

import {
  DYMOD_ARTIFACT_MEDIA_TYPE,
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
} from '@daoyuan/domain/dymod/media-types';
import {
  artifactDownloadCapabilityResponseCodec,
} from '@daoyuan/domain/registry/artifact-download';


import { createWorkshopPrivateArtifactClient } from './private-artifact-fetch';
import { WorkshopPrivateArtifactReadError } from './errors';

const origin = 'https://workshop.example';
const packageId =
  'mod:pub_v1_0123456789abcdef0123456789abcdef.private_fetch';
const version = '1.2.3';
const signingUrl =
  'https://private-blob.example/artifact.dymod?token=private-secret';
const signingKeyId = 'workshop-signing-key';

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await nativeSubtleForTest().digest(
    'SHA-256',
    Uint8Array.from(bytes).buffer,
  );
  return [...new Uint8Array(digest)]
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('');
}

function response(
  bytes: Uint8Array,
  contentType: string,
): Response {
  return new Response(Uint8Array.from(bytes).buffer, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(bytes.byteLength),
    },
  });
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

function controlledBodyResponse(input: Readonly<{
  cancel?: () => Promise<void>;
  contentLength: number;
  contentType: string;
}>) {
  const readStarted = deferred<void>();
  const cancel = vi.fn(input.cancel ?? (async () => undefined));
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start(value) { controller = value; },
    pull() { readStarted.resolve(); },
    cancel,
  }, { highWaterMark: 0 });
  return {
    readStarted: readStarted.promise,
    cancel,
    controller,
    response: new Response(body, {
      headers: {
        'Content-Length': String(input.contentLength),
        'Content-Type': input.contentType,
      },
    }),
  };
}

async function fixture(input: Readonly<{
  packageId?: string;
  artifactBytes?: Uint8Array;
}> = {}) {
  const artifactBytes = input.artifactBytes ?? new Uint8Array([9, 8, 7, 6]);
  const releaseDocumentBytes = new TextEncoder().encode('release-document');
  const release = {
    packageId: input.packageId ?? packageId,
    version,
    artifact: {
      sha256: await sha256(artifactBytes),
      byteLength: artifactBytes.byteLength,
      mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
    },
    releaseDocumentSha256: await sha256(releaseDocumentBytes),
  };
  const capability = artifactDownloadCapabilityResponseCodec.encode({
    packageId: release.packageId,
    version,
    artifact: release.artifact,
    signingKeyId,
    download: {
      url: signingUrl,
      validUntil: '2026-07-24T12:05:00.000Z',
    },
  });
  const capabilityBytes = new TextEncoder().encode(JSON.stringify(capability));
  return {
    artifactBytes,
    capabilityBytes,
    release,
    releaseDocumentBytes,
  };
}

describe('Workshop private artifact client', () => {
  it.each(['document', 'artifact'] as const)('preserves crypto execution failure while hashing the %s', async (stage) => {
    const data = await fixture();
    const client = createWorkshopPrivateArtifactClient({
      origin,
      fetchCapability: async () => response(data.capabilityBytes, 'application/json'),
      fetch: async () => response(data.artifactBytes, DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE),
      now: () => Date.parse('2026-07-24T12:00:00.000Z'),
    });
    const digest = nativeSubtleForTest().digest.bind(nativeSubtleForTest());
    const cause = new DOMException('private engine detail', 'OperationError');
    const target = stage === 'artifact' ? data.artifactBytes : data.releaseDocumentBytes;
    const spy = vi.spyOn(nativeSubtleForTest(), 'digest').mockImplementation((algorithm, bytes) => {
      const hashed = ArrayBuffer.isView(bytes)
        ? Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
        : Buffer.from(bytes);
      if (hashed.equals(Buffer.from(target))) return Promise.reject(cause);
      return digest(algorithm, bytes);
    });
    try {
      await expect(client.download({ release: data.release, releaseDocumentBytes: data.releaseDocumentBytes }))
        .rejects.toMatchObject({ reason: 'CRYPTO_OPERATION_FAILED', cause });
    } finally {
      spy.mockRestore();
    }
  });

  it('frees each owned artifact chunk once it is copied and leaves borrowed chunks intact', async () => {
    const data = await fixture();
    const owned = [data.artifactBytes.slice(0, 1), data.artifactBytes.slice(1, 3)];
    const borrowed = Uint8Array.from(data.artifactBytes);
    const client = createWorkshopPrivateArtifactClient({
      origin,
      fetchCapability: async () => response(data.capabilityBytes, 'application/json'),
      fetch: async () => new Response(new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of owned) controller.enqueue(chunk);
          controller.enqueue(borrowed.subarray(3));
          controller.close();
        },
      }), { headers: { 'Content-Type': DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE } }),
      now: () => Date.parse('2026-07-24T12:00:00.000Z'),
    });

    const artifact = await client.download({
      release: data.release,
      releaseDocumentBytes: data.releaseDocumentBytes,
    });
    expect(artifact.artifactBytes).toEqual(data.artifactBytes);
    expect(owned.map(({ byteLength }) => byteLength)).toEqual([0, 0]);
    expect(borrowed).toEqual(data.artifactBytes);
  });

  it('uses the shared capability fetch for the first hop and no credentials for Blob', async () => {
    const data = await fixture();
    const capabilityRequests: Request[] = [];
    const blobRequests: Request[] = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      blobRequests.push(
        input instanceof Request ? input : new Request(input, init),
      );
      return new Response(new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(data.artifactBytes.subarray(0, 1));
          controller.enqueue(data.artifactBytes.subarray(1));
          controller.close();
        },
      }), { headers: { 'Content-Type': DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE } });
    });
    const fetchCapability = vi.fn(async (
      input: string | URL,
      init: RequestInit,
    ) => {
      const headers = new Headers(init.headers);
      headers.set('Authorization', 'DPoP access-token');
      headers.set('DPoP', 'proof');
      capabilityRequests.push(new Request(input, { ...init, headers }));
      return response(data.capabilityBytes, 'application/json');
    });
    const client = createWorkshopPrivateArtifactClient({
      origin,
      fetch,
      fetchCapability,
      now: () => Date.parse('2026-07-24T12:00:00.000Z'),
    });

    await expect(client.download({
      release: data.release,
      releaseDocumentBytes: data.releaseDocumentBytes,
    })).resolves.toEqual({
      release: data.release,
      releaseDocumentBytes: data.releaseDocumentBytes,
      artifactBytes: data.artifactBytes,
    });

    expect(fetchCapability).toHaveBeenCalledOnce();
    expect(capabilityRequests[0]?.url).toBe(
      `${origin}${registryArtifactDownloadApiPath(packageId, version)}`,
    );
    expect(capabilityRequests[0]?.credentials).toBe('include');
    expect(capabilityRequests[0]?.headers.get('Authorization'))
      .toBe('DPoP access-token');
    expect(blobRequests[0]?.url).toBe(signingUrl);
    expect(blobRequests[0]?.credentials).toBe('omit');
    expect(blobRequests[0]?.referrerPolicy).toBe('no-referrer');
    expect(blobRequests[0]?.redirect).toBe('error');
    expect(blobRequests[0]?.headers.get('Authorization')).toBeNull();
    expect(blobRequests[0]?.headers.get('DPoP')).toBeNull();
    expect(blobRequests[0]?.headers.get('Cookie')).toBeNull();
  });

  it('transfers only the verified document when its view shares a larger buffer', async () => {
    const data = await fixture();
    const shared = new Uint8Array(data.releaseDocumentBytes.length + 1);
    shared.set(data.releaseDocumentBytes, 1);
    const client = createWorkshopPrivateArtifactClient({
      origin,
      fetchCapability: async () => response(data.capabilityBytes, 'application/json'),
      fetch: async () => response(data.artifactBytes, DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE),
      now: () => Date.parse('2026-07-24T12:00:00.000Z'),
    });
    const transfer = await client.download({ release: data.release, releaseDocumentBytes: shared.subarray(1) });
    expect(new Uint8Array(transfer.releaseDocumentBytes.buffer)).toEqual(data.releaseDocumentBytes);
  });

  it.each(['mismatched', 'expired'] as const)('rejects a %s capability before the Blob hop', async (rejection) => {
    const data = await fixture();
    const capability = artifactDownloadCapabilityResponseCodec.encode({
      packageId,
      version,
      artifact: {
        ...data.release.artifact,
        sha256: rejection === 'mismatched' ? 'f'.repeat(64) : data.release.artifact.sha256,
      },
      signingKeyId,
      download: {
        url: signingUrl,
        validUntil: rejection === 'expired' ? '2026-07-24T12:00:00.000Z' : '2026-07-24T12:05:00.000Z',
      },
    });
    const fetch = vi.fn(async () => response(
      new TextEncoder().encode(JSON.stringify(capability)),
      'application/json',
    ));
    const client = createWorkshopPrivateArtifactClient({
      origin,
      fetch,
      fetchCapability: fetch,
      now: () => Date.parse('2026-07-24T12:00:00.000Z'),
    });

    await expect(client.download({
      release: data.release,
      releaseDocumentBytes: data.releaseDocumentBytes,
    })).rejects.toMatchObject({
      reason: rejection === 'mismatched' ? 'verification-failed' : 'download-expired',
      stage: 'capability',
    });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it.each([
    [401, 'authorization-required'],
    [403, 'permission-denied'],
    [404, 'release-unavailable'],
    [410, 'release-unavailable'],
    [429, 'rate-limited'],
    [503, 'temporarily-unavailable'],
  ] as const)(
    'classifies a %s capability response without exposing its body',
    async (status, reason) => {
      const data = await fixture();
      const fetchCapability = vi.fn(async () => new Response('private', {
        status,
      }));
      const client = createWorkshopPrivateArtifactClient({
        origin,
        fetchCapability,
        now: () => Date.parse('2026-07-24T12:00:00.000Z'),
      });

      await expect(client.download({
        release: data.release,
        releaseDocumentBytes: data.releaseDocumentBytes,
      })).rejects.toMatchObject({
        reason,
        stage: 'capability',
      });
    },
  );

  it.each([404, 410] as const)(
    'reports a %s signed object after a valid capability as a delivery failure',
    async (status) => {
      const data = await fixture();
      const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
      setWorkshopClientRemoteReporter(reporter);
      try {
        const client = createWorkshopPrivateArtifactClient({
          origin,
          fetchCapability: async () => response(data.capabilityBytes, 'application/json'),
          fetch: async () => new Response('private', { status }),
          now: () => Date.parse('2026-07-24T12:00:00.000Z'),
        });

        const error = await client.download(data).catch((caught: unknown) => caught);

        expect(error).toMatchObject({ reason: 'temporarily-unavailable', stage: 'artifact', status });
        expect(console.error).toHaveBeenCalledWith(expect.any(String), error);
        await vi.waitFor(() => expect(reporter.reports).toHaveLength(1));
        expect(reporter.reports[0]?.failure.error).toMatchObject({ phase: 'artifact', providerStatus: status });
        expect(JSON.stringify(reporter.reports[0]?.failure)).not.toContain(signingUrl);
      } finally {
        setWorkshopClientRemoteReporter(createFakeBrowserFailureReporter('rejected'));
      }
    },
  );

  it.each(['capability', 'artifact'] as const)('keeps Retry-After and network cause at %s', async (stage) => {
    const data = await fixture();
    const rateLimited = () => new Response('private', { status: 429, headers: { 'Retry-After': '12' } });
    const client = createWorkshopPrivateArtifactClient({
      origin,
      fetchCapability: async () => stage === 'capability' ? rateLimited() : response(data.capabilityBytes, 'application/json'),
      fetch: async () => rateLimited(),
      now: () => Date.parse('2026-07-24T12:00:00.000Z'),
    });
    await expect(client.download(data)).rejects.toMatchObject({ reason: 'rate-limited', stage, status: 429, retryAfterMilliseconds: 12_000 });
    const cause = new Error(signingUrl);
    const failed = createWorkshopPrivateArtifactClient({
      origin,
      fetchCapability: async () => { if (stage === 'capability') throw cause; return response(data.capabilityBytes, 'application/json'); },
      fetch: async () => { throw cause; },
      now: () => Date.parse('2026-07-24T12:00:00.000Z'),
    });
    const error = await failed.download(data).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ reason: 'temporarily-unavailable', stage, cause, detail: 'network', status: null });
    expect(console.error).toHaveBeenCalledWith(expect.any(String), error);
    expect(JSON.stringify(error)).not.toContain(signingUrl);
  });

  it('retains the server failure ID in both public error and local Console', async () => {
    const data = await fixture();
    const failureId = '42ca120c-fc08-44f1-9654-1885ccf2fed4';
    const client = createWorkshopPrivateArtifactClient({
      origin,
      fetchCapability: async () => new Response('private response', {
        status: 503,
        headers: { 'X-Workshop-Failure-Id': failureId, 'Retry-After': 'Fri, 24 Jul 2026 12:00:15 GMT' },
      }),
      now: () => Date.parse('2026-07-24T12:00:00.000Z'),
    });
    const error = await client.download(data).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ failureId, reportedByServer: true, status: 503, retryAfterMilliseconds: 15_000 });
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining(failureId), error);
    expect(JSON.stringify(error)).not.toContain('private response');
  });

  it.each([
    ['length', new Uint8Array([1, 2]), 'artifact', 'byte-length'],
    ['digest', new Uint8Array([1, 2, 3, 4]), 'verification', 'digest'],
  ] as const)('distinguishes artifact %s failure safely', async (_label, bytes, stage, detail) => {
    const data = await fixture();
    const client = createWorkshopPrivateArtifactClient({
      origin,
      fetchCapability: async () => response(data.capabilityBytes, 'application/json'),
      fetch: async () => response(bytes, DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE),
      now: () => Date.parse('2026-07-24T12:00:00.000Z'),
    });
    await expect(client.download(data)).rejects.toMatchObject({
      reason: 'verification-failed', stage, detail,
      ...(_label === 'length' ? { diagnostic: { declaredBytes: bytes.byteLength } } : {}),
    });
  });

  it.each([3, 5])('rejects a streamed artifact of %s bytes without a declared length', async (length) => {
    const data = await fixture();
    const cancel = vi.fn(() => new Promise<void>(() => undefined));
    const artifactResponse = new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(length));
        if (length < data.artifactBytes.byteLength) controller.close();
      },
      cancel,
    }), { headers: { 'Content-Type': DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE } });
    const client = createWorkshopPrivateArtifactClient({
      origin,
      fetchCapability: async () => response(data.capabilityBytes, 'application/json'),
      fetch: async () => artifactResponse,
      now: () => Date.parse('2026-07-24T12:00:00.000Z'),
    });

    await expect(client.download(data)).rejects.toMatchObject({
      reason: 'verification-failed', stage: 'artifact', detail: 'byte-length',
      diagnostic: { expectedBytes: data.artifactBytes.byteLength, receivedBytes: length },
    });
    expect(artifactResponse.body?.locked).toBe(false);
    if (length > data.artifactBytes.byteLength) expect(cancel).toHaveBeenCalledOnce();
  });

  it.each([
    { stage: 'capability', length: '02' },
    { stage: 'artifact', length: '02' },
    { stage: 'capability', length: '9007199254740992' },
    { stage: 'artifact', length: '9007199254740992' },
  ])('releases $stage with invalid Content-Length $length without reporting it as a size', async ({ stage, length }) => {
    const data = await fixture();
    const cancel = vi.fn(() => new Promise<void>(() => undefined));
    const rejected = new Response(new ReadableStream({ cancel }), {
      headers: {
        'Content-Type': stage === 'capability' ? 'application/json' : DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
        'Content-Length': length,
      },
    });
    const client = createWorkshopPrivateArtifactClient({
      origin,
      fetchCapability: async () => stage === 'capability' ? rejected : response(data.capabilityBytes, 'application/json'),
      fetch: async () => rejected,
      now: () => Date.parse('2026-07-24T12:00:00.000Z'),
    });
    const failure = await client.download(data).catch((error: unknown) => error);
    expect(failure).toMatchObject({ stage, detail: 'byte-length' });
    expect((failure as WorkshopPrivateArtifactReadError).diagnostic).not.toHaveProperty('declaredBytes');
    expect(cancel).toHaveBeenCalledOnce();
  });

  it.each([
    // CORS hides Content-Encoding, so another declared length may be the compressed one.
    { type: 'cors', outcome: 'downloads' },
    { type: 'basic', outcome: 'rejects' },
  ])('$outcome an artifact whose $type response declares another length', async ({ type, outcome }) => {
    const data = await fixture();
    const artifact = Object.defineProperty(new Response(Uint8Array.from(data.artifactBytes).buffer, {
      headers: { 'Content-Type': DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE, 'Content-Length': '2' },
    }), 'type', { value: type });
    const client = createWorkshopPrivateArtifactClient({
      origin,
      fetchCapability: async () => response(data.capabilityBytes, 'application/json'),
      fetch: async () => artifact,
      now: () => Date.parse('2026-07-24T12:00:00.000Z'),
    });
    const downloading = client.download(data);
    if (outcome === 'downloads') await expect(downloading).resolves.toBeDefined();
    else await expect(downloading).rejects.toMatchObject({ stage: 'artifact', detail: 'byte-length' });
  });

  it('never includes the signed URL in public errors', async () => {
    const data = await fixture();
    const fetch = vi.fn()
      .mockResolvedValueOnce(response(data.capabilityBytes, 'application/json'))
      .mockResolvedValueOnce(new Response('denied', { status: 403 }));
    const client = createWorkshopPrivateArtifactClient({
      origin,
      fetch,
      fetchCapability: fetch,
      now: () => Date.parse('2026-07-24T12:00:00.000Z'),
    });

    const error = await client.download({
      release: data.release,
      releaseDocumentBytes: data.releaseDocumentBytes,
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(WorkshopPrivateArtifactReadError);
    expect(error).toMatchObject({
      reason: 'download-expired',
      stage: 'artifact',
      status: 403,
    });
    expect(JSON.stringify(error)).not.toContain(signingUrl);
    expect((error as Error).message).not.toContain(signingUrl);
  });

  it('keeps an already-aborted caller silent without starting a download', async () => {
    const data = await fixture();
    const fetchCapability = vi.fn();
    const client = createWorkshopPrivateArtifactClient({ origin, fetchCapability });
    const controller = new AbortController();
    const reason = new WorkshopPrivateArtifactReadError('temporarily-unavailable');
    controller.abort(reason);

    await expect(client.download({ ...data, signal: controller.signal })).rejects.toMatchObject({
      reason: 'temporarily-unavailable', stage: 'transport', detail: 'cancelled', cause: reason,
    });
    expect(reason.diagnostic).toBeUndefined();
    expect(fetchCapability).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });

  it('keeps the first failure intact when its sibling downloads are cancelled with it', async () => {
    // #1289: a caller that stops siblings with the first failure must still
    // report that failure's own package and byte counts.
    const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
    setWorkshopClientRemoteReporter(reporter);
    try {
      const failing = await fixture({ artifactBytes: new Uint8Array(6).fill(1) });
      const sibling = await fixture({
        packageId: 'mod:pub_v1_0123456789abcdef0123456789abcdef.sibling',
        artifactBytes: new Uint8Array(4).fill(2),
      });
      const failingUrl = 'https://private-blob.example/failing.dymod';
      const capabilityFor = (data: typeof failing, url: string) => new TextEncoder().encode(JSON.stringify(
        artifactDownloadCapabilityResponseCodec.encode({
          packageId: data.release.packageId,
          version,
          artifact: data.release.artifact,
          signingKeyId,
          download: { url, validUntil: '2026-07-24T12:05:00.000Z' },
        }),
      ));
      let pulls = 0;
      const interrupted = new Response(new ReadableStream<Uint8Array>({
        pull(controller) {
          pulls += 1;
          if (pulls === 1) controller.enqueue(failing.artifactBytes.slice(0, 3));
          else controller.error(new TypeError('network error'));
        },
      }, { highWaterMark: 0 }), {
        headers: { 'Content-Length': '6', 'Content-Type': DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE },
      });
      const siblingBody = controlledBodyResponse({
        contentLength: sibling.artifactBytes.byteLength,
        contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
      });
      const siblingGate = deferred<void>();
      const fetch = vi.fn(async (request: RequestInfo | URL) => {
        if ((request as Request).url === failingUrl) {
          await siblingBody.readStarted;
          return interrupted;
        }
        siblingGate.resolve();
        return siblingBody.response;
      });
      const client = createWorkshopPrivateArtifactClient({
        origin,
        fetch,
        fetchCapability: async (url) => String(url).includes(encodeURIComponent(sibling.release.packageId))
          ? response(capabilityFor(sibling, signingUrl), 'application/json')
          : response(capabilityFor(failing, failingUrl), 'application/json'),
        now: () => Date.parse('2026-07-24T12:00:00.000Z'),
      });
      const shared = new AbortController();
      const siblingDownload = client.download({ ...sibling, signal: shared.signal })
        .catch((caught: unknown) => caught);
      await siblingGate.promise;
      const first = await client.download({ ...failing, signal: shared.signal })
        .catch((caught: unknown) => caught);
      if (!(first instanceof WorkshopPrivateArtifactReadError)) throw new Error('Expected a read failure');
      const firstDiagnostic = structuredClone(first.diagnostic);
      shared.abort(first);
      const cancelled = await siblingDownload;

      expect(first.diagnostic).toEqual(firstDiagnostic);
      expect(first.diagnostic).toMatchObject({
        packageId: failing.release.packageId,
        artifactBytes: 6,
        expectedBytes: 6,
        receivedBytes: 3,
      });
      expect(cancelled).not.toBe(first);
      expect(cancelled).toMatchObject({
        stage: 'transport',
        detail: 'cancelled',
        cause: first,
        diagnostic: expect.objectContaining({
          packageId: sibling.release.packageId,
          expectedBytes: 4,
          receivedBytes: 0,
        }),
      });
      await vi.waitFor(() => expect(reporter.reports).toHaveLength(1));
      expect(reporter.reports[0]?.failure.error).toMatchObject({ phase: 'artifact', providerStatus: 200 });

      const retried = createWorkshopPrivateArtifactClient({
        origin,
        fetch: async () => response(failing.artifactBytes, DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE),
        fetchCapability: async () => response(capabilityFor(failing, failingUrl), 'application/json'),
        now: () => Date.parse('2026-07-24T12:00:00.000Z'),
      });
      await expect(retried.download(failing)).resolves.toMatchObject({ artifactBytes: failing.artifactBytes });
    } finally {
      setWorkshopClientRemoteReporter(createFakeBrowserFailureReporter('rejected'));
    }
  });

  it('reports an artifact request and a later capability request that got no response separately', async () => {
    // #1294: connectivity lost during the Blob hop, then during the next
    // attempt's capability request. Each attempt is its own report, says that
    // no response arrived, and a later attempt recovers with a new capability.
    const data = await fixture();
    const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
    setWorkshopClientRemoteReporter(reporter);
    try {
      const offline = () => new TypeError('Failed to fetch');
      const fetchCapability = vi.fn()
        .mockImplementationOnce(async () => response(data.capabilityBytes, 'application/json'))
        .mockImplementationOnce(async () => { throw offline(); })
        .mockImplementationOnce(async () => response(data.capabilityBytes, 'application/json'));
      const fetch = vi.fn()
        .mockImplementationOnce(async () => { throw offline(); })
        .mockImplementationOnce(async () => response(data.artifactBytes, DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE));
      const client = createWorkshopPrivateArtifactClient({
        origin, fetch, fetchCapability, now: () => Date.parse('2026-07-24T12:00:00.000Z'),
      });

      const transfer = await client.download(data).catch((caught: unknown) => caught);
      const capability = await client.download(data).catch((caught: unknown) => caught);

      expect(transfer).toMatchObject({ reason: 'temporarily-unavailable', stage: 'artifact', detail: 'network', status: null });
      expect(capability).toMatchObject({ reason: 'temporarily-unavailable', stage: 'capability', detail: 'network', status: null });
      await vi.waitFor(() => expect(reporter.reports).toHaveLength(2));
      expect(reporter.reports.map(({ failure }) => failure.error)).toEqual([
        expect.objectContaining({ phase: 'artifact', reason: 'temporarily-unavailable', code: 'WORKSHOP_PRIVATE_ARTIFACT_ARTIFACT_NETWORK' }),
        expect.objectContaining({ phase: 'capability', reason: 'temporarily-unavailable', code: 'WORKSHOP_PRIVATE_ARTIFACT_CAPABILITY_NETWORK' }),
      ]);
      expect(reporter.reports.map(({ failure }) => failure.error)).not.toContainEqual(
        expect.objectContaining({ providerStatus: expect.anything() }),
      );
      const failureIds = [transfer, capability].map((error) => (error as WorkshopPrivateArtifactReadError).failureId);
      expect(new Set(failureIds).size).toBe(2);
      expect(fetch).toHaveBeenCalledOnce();

      await expect(client.download(data)).resolves.toMatchObject({ artifactBytes: data.artifactBytes });
      expect(fetchCapability).toHaveBeenCalledTimes(3);
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      setWorkshopClientRemoteReporter(createFakeBrowserFailureReporter('rejected'));
    }
  });

  it('rejects a hung body read on caller abort without awaiting reader cancellation', async () => {
    const data = await fixture();
    const artifactResponse = controlledBodyResponse({
      cancel: () => new Promise<void>(() => undefined),
      contentLength: data.artifactBytes.byteLength,
      contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
    });
    const fetch = vi.fn(async () => artifactResponse.response);
    const fetchCapability = vi.fn(async () => response(
      data.capabilityBytes,
      'application/json',
    ));
    const client = createWorkshopPrivateArtifactClient({
      deadlineMilliseconds: 1_000,
      fetch,
      fetchCapability,
      now: () => Date.parse('2026-07-24T12:00:00.000Z'),
      origin,
    });
    const controller = new AbortController();
    const download = client.download({
      release: data.release,
      releaseDocumentBytes: data.releaseDocumentBytes,
      signal: controller.signal,
    });
    await artifactResponse.readStarted;

    const callerReason = new Error('page lifecycle ended');
    controller.abort(callerReason);
    const cancelled = await download.catch((caught: unknown) => caught);
    expect(cancelled).toMatchObject({
      reason: 'temporarily-unavailable', stage: 'transport', detail: 'cancelled', cause: callerReason,
    });
    expect(artifactResponse.cancel)
      .toHaveBeenCalledExactlyOnceWith(cancelled);
    expect(artifactResponse.response.body?.locked).toBe(false);
    expect(console.error).not.toHaveBeenCalled();
  });

  it('keeps one deadline across capability headers, body, and Blob fetch', async () => {
    const data = await fixture();
    const test = makeTestRunner();
    try {
      const capabilityHeaders = deferred<Response>();
      const capabilityResponse = controlledBodyResponse({
        contentLength: data.capabilityBytes.byteLength,
        contentType: 'application/json',
      });
      const blobHeaders = deferred<Response>();
      const capabilityFetchStarted = deferred<void>();
      const blobFetchStarted = deferred<void>();
      const fetchCapability = vi.fn(() => {
        capabilityFetchStarted.resolve();
        return capabilityHeaders.promise;
      });
      const fetch = vi.fn(() => {
        blobFetchStarted.resolve();
        return blobHeaders.promise;
      });
      const client = createWorkshopPrivateArtifactClient({
        deadlineMilliseconds: 100,
        fetch,
        fetchCapability,
        now: () => Date.parse('2026-07-24T12:00:00.000Z'),
        origin,
        runner: test.runner,
      });
      let settled = false;
      const outcome = client.download({
        release: data.release,
        releaseDocumentBytes: data.releaseDocumentBytes,
      }).then(
        () => null,
        (error: unknown) => error,
      );
      void outcome.then(() => {
        settled = true;
      });
      await capabilityFetchStarted.promise;
      await test.nextWakeUp();

      await test.advance(40);
      capabilityHeaders.resolve(capabilityResponse.response);
      await capabilityResponse.readStarted;
      await test.advance(40);
      capabilityResponse.controller.enqueue(data.capabilityBytes);
      capabilityResponse.controller.close();
      await blobFetchStarted.promise;
      await test.advance(19);
      expect(settled).toBe(false);

      await test.advance(1);
      await expect(outcome)
        .resolves.toBeInstanceOf(WorkshopPrivateArtifactReadError);
      expect(fetchCapability).toHaveBeenCalledOnce();
      expect(fetch).toHaveBeenCalledOnce();
    } finally {
      await test.dispose();
    }
  });

  it('allows a delayed capability response within the download budget', async () => {
    const data = await fixture();
    const test = makeTestRunner();
    try {
      const capabilityHeaders = deferred<Response>();
      const capabilityFetchStarted = deferred<void>();
      const fetchCapability = vi.fn(() => {
        capabilityFetchStarted.resolve();
        return capabilityHeaders.promise;
      });
      const fetch = vi.fn(async () => response(
        data.artifactBytes,
        DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
      ));
      const client = createWorkshopPrivateArtifactClient({
        fetch,
        fetchCapability,
        now: () => Date.parse('2026-07-24T12:00:00.000Z'),
        origin,
        runner: test.runner,
      });
      const pending = client.download({
        release: data.release,
        releaseDocumentBytes: data.releaseDocumentBytes,
      });
      await capabilityFetchStarted.promise;
      await test.nextWakeUp();

      await test.advance(35_000);
      capabilityHeaders.resolve(response(data.capabilityBytes, 'application/json'));
      await expect(pending).resolves.toEqual({
        release: data.release,
        releaseDocumentBytes: data.releaseDocumentBytes,
        artifactBytes: data.artifactBytes,
      });
      expect(fetch).toHaveBeenCalledOnce();
    } finally {
      await test.dispose();
    }
  });

  it('keeps an interrupted artifact body unverified and lets a fresh download recover', async () => {
    // #1089: the signed object answered 200, then the body stream failed
    // part way. The client must not hash or return the partial bytes, and a
    // fresh download must fetch a new capability and the whole object again.
    const data = await fixture();
    const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
    setWorkshopClientRemoteReporter(reporter);
    const digest = nativeSubtleForTest().digest.bind(nativeSubtleForTest());
    const hashed: number[] = [];
    const spy = vi.spyOn(nativeSubtleForTest(), 'digest').mockImplementation((algorithm, bytes) => {
      hashed.push(bytes.byteLength);
      return digest(algorithm, bytes);
    });
    try {
      const interrupted = () => {
        let pulls = 0;
        return new Response(new ReadableStream<Uint8Array>({
          pull(controller) {
            pulls += 1;
            if (pulls === 1) controller.enqueue(data.artifactBytes.slice(0, 2));
            else controller.error(new TypeError('network error'));
          },
        }, { highWaterMark: 0 }), {
          headers: {
            'Content-Length': String(data.artifactBytes.byteLength),
            'Content-Type': DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
          },
        });
      };
      const fetch = vi.fn()
        .mockImplementationOnce(async () => interrupted())
        .mockImplementationOnce(async () => response(data.artifactBytes, DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE));
      const fetchCapability = vi.fn(async () => response(data.capabilityBytes, 'application/json'));
      const client = createWorkshopPrivateArtifactClient({
        origin,
        fetch,
        fetchCapability,
        now: () => Date.parse('2026-07-24T12:00:00.000Z'),
      });

      const failure = await client.download(data).catch((caught: unknown) => caught);

      expect(failure).toBeInstanceOf(WorkshopPrivateArtifactReadError);
      // An interrupted stream is a delivery failure with the response status,
      // not a completed body with the wrong length (`verification-failed`).
      expect(failure).toMatchObject({
        reason: 'temporarily-unavailable', stage: 'artifact', status: 200, detail: undefined,
      });
      expect((failure as WorkshopPrivateArtifactReadError).diagnostic).toMatchObject({
        readStage: 'artifact', declaredBytes: 4, expectedBytes: 4, receivedBytes: 2,
      });
      // Only the release document was hashed: the partial artifact never was.
      expect(hashed).toEqual([data.releaseDocumentBytes.byteLength]);
      await vi.waitFor(() => expect(reporter.reports).toHaveLength(1));
      expect(reporter.reports[0]?.failure.error).toMatchObject({
        reason: 'temporarily-unavailable', phase: 'artifact', providerStatus: 200,
      });
      expect(JSON.stringify(reporter.reports[0]?.failure)).not.toContain(signingUrl);

      await expect(client.download(data)).resolves.toEqual({
        release: data.release,
        releaseDocumentBytes: data.releaseDocumentBytes,
        artifactBytes: data.artifactBytes,
      });
      expect(fetchCapability).toHaveBeenCalledTimes(2);
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      spy.mockRestore();
      setWorkshopClientRemoteReporter(createFakeBrowserFailureReporter('rejected'));
    }
  });

  it('classifies a body that ends early without a stream error as a length failure', async () => {
    const data = await fixture();
    const client = createWorkshopPrivateArtifactClient({
      origin,
      fetchCapability: async () => response(data.capabilityBytes, 'application/json'),
      // No Content-Length: the short body is only visible once it completes.
      fetch: async () => new Response(Uint8Array.from(data.artifactBytes.subarray(0, 2)).buffer, {
        headers: { 'Content-Type': DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE },
      }),
      now: () => Date.parse('2026-07-24T12:00:00.000Z'),
    });

    await expect(client.download(data)).rejects.toMatchObject({
      reason: 'verification-failed',
      stage: 'artifact',
      detail: 'byte-length',
      diagnostic: expect.objectContaining({ expectedBytes: 4, receivedBytes: 2 }),
    });
  });

  it('enforces the deadline while a response stream read is hung', async () => {
    const data = await fixture();
    const test = makeTestRunner();
    try {
      const artifactResponse = controlledBodyResponse({
        contentLength: data.artifactBytes.byteLength,
        contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
      });
      const fetch = vi.fn(async () => artifactResponse.response);
      const fetchCapability = vi.fn(async () => response(
        data.capabilityBytes,
        'application/json',
      ));
      const client = createWorkshopPrivateArtifactClient({
        deadlineMilliseconds: 25,
        fetch,
        fetchCapability,
        now: () => Date.parse('2026-07-24T12:00:00.000Z'),
        origin,
        runner: test.runner,
      });
      const caller = new AbortController();
      const outcome = client.download({
        release: data.release,
        releaseDocumentBytes: data.releaseDocumentBytes,
        signal: caller.signal,
      }).then(
        () => null,
        (error: unknown) => error,
      );
      await artifactResponse.readStarted;
      await test.nextWakeUp();

      await test.advance(24);
      expect(artifactResponse.cancel).not.toHaveBeenCalled();
      await test.advance(1);

      await expect(outcome)
        .resolves.toBeInstanceOf(WorkshopPrivateArtifactReadError);
      expect(artifactResponse.cancel).toHaveBeenCalledOnce();
      expect(artifactResponse.response.body?.locked).toBe(false);
      expect(caller.signal.aborted).toBe(false);
      const failure = await outcome;
      if (!(failure instanceof WorkshopPrivateArtifactReadError)) throw new Error('Expected safe timeout failure');
      expect(failure.diagnostic).toEqual({
        readStage: 'artifact',
        deadlineMs: 25,
        expectedBytes: data.artifactBytes.byteLength,
        maximumBytes: data.artifactBytes.byteLength,
        declaredBytes: data.artifactBytes.byteLength,
        receivedBytes: 0,
        packageId: data.release.packageId,
        version: data.release.version,
        artifactBytes: data.artifactBytes.byteLength,
        releaseDocumentBytes: data.releaseDocumentBytes.byteLength,
      });
      expect(failure.failureId).toEqual(expect.any(String));
      expect(console.error).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining(failure.failureId!), failure,
      );
    } finally {
      await test.dispose();
    }
  });
});

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
