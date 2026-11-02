import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import { registryArtifactDownloadApiPath } from '@daoyuan/domain/registry/artifact-download';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DYMOD_ARTIFACT_MEDIA_TYPE,
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
} from '@daoyuan/domain/dymod/media-types';
import {
  artifactDownloadCapabilityResponseCodec,
} from '@daoyuan/domain/registry/artifact-download';


import {
  createWorkshopPrivateArtifactClient,
  WorkshopPrivateArtifactReadError,
} from './private-artifact-fetch';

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
  firstRead: Promise<ReadableStreamReadResult<Uint8Array>>;
}>) {
  const readStarted = deferred<void>();
  let readCount = 0;
  const reader = {
    cancel: vi.fn(input.cancel ?? (async () => undefined)),
    read: vi.fn(() => {
      readCount += 1;
      if (readCount === 1) {
        readStarted.resolve();
        return input.firstRead;
      }
      return Promise.resolve({
        done: true,
        value: undefined,
      } satisfies ReadableStreamReadResult<Uint8Array>);
    }),
    releaseLock: vi.fn(),
  };
  const body = {
    cancel: reader.cancel,
    getReader: () => reader,
  };
  return {
    readStarted: readStarted.promise,
    reader,
    response: {
      body,
      headers: new Headers({
        'Content-Length': String(input.contentLength),
        'Content-Type': input.contentType,
      }),
      ok: true,
      redirected: false,
      status: 200,
      type: 'basic',
    } as unknown as Response,
  };
}

async function fixture() {
  const artifactBytes = new Uint8Array([9, 8, 7, 6]);
  const releaseDocumentBytes = new TextEncoder().encode('release-document');
  const release = {
    packageId,
    version,
    artifact: {
      sha256: await sha256(artifactBytes),
      byteLength: artifactBytes.byteLength,
      mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
    },
    releaseDocumentSha256: await sha256(releaseDocumentBytes),
  };
  const capability = artifactDownloadCapabilityResponseCodec.encode({
    packageId,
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
      if (bytes instanceof ArrayBuffer && Buffer.from(bytes).equals(Buffer.from(target))) {
        return Promise.reject(cause);
      }
      return digest(algorithm, bytes);
    });
    try {
      await expect(client.download({ release: data.release, releaseDocumentBytes: data.releaseDocumentBytes }))
        .rejects.toMatchObject({ reason: 'CRYPTO_OPERATION_FAILED', cause });
    } finally {
      spy.mockRestore();
    }
  });

  it('uses the shared capability fetch for the first hop and no credentials for Blob', async () => {
    const data = await fixture();
    const capabilityRequests: Request[] = [];
    const blobRequests: Request[] = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      blobRequests.push(
        input instanceof Request ? input : new Request(input, init),
      );
      return response(
        data.artifactBytes,
        DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
      );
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

  it('fails closed on stale or mismatched capabilities before the Blob hop', async () => {
    const data = await fixture();
    const mismatched = artifactDownloadCapabilityResponseCodec.encode({
      packageId,
      version,
      artifact: {
        ...data.release.artifact,
        sha256: 'f'.repeat(64),
      },
      signingKeyId,
      download: {
        url: signingUrl,
        validUntil: '2026-07-24T12:05:00.000Z',
      },
    });
    const fetch = vi.fn(async () => response(
      new TextEncoder().encode(JSON.stringify(mismatched)),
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
      reason: 'verification-failed',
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
    expect(error).toMatchObject({ reason: 'temporarily-unavailable', stage, cause });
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

  it('rejects artifact length and digest mismatches', async () => {
    const data = await fixture();
    const fetch = vi.fn()
      .mockResolvedValueOnce(response(data.capabilityBytes, 'application/json'))
      .mockResolvedValueOnce(response(
        new Uint8Array([9, 8, 7, 0]),
        DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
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
    })).rejects.toMatchObject({ reason: 'verification-failed' });
  });

  it('keeps an already-aborted caller silent without starting a download', async () => {
    const data = await fixture();
    const fetchCapability = vi.fn();
    const client = createWorkshopPrivateArtifactClient({ origin, fetchCapability });
    const controller = new AbortController();
    const reason = new WorkshopPrivateArtifactReadError('temporarily-unavailable');
    controller.abort(reason);

    await expect(client.download({ ...data, signal: controller.signal })).rejects.toBe(reason);
    expect(fetchCapability).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });

  it('rejects a hung body read on caller abort without awaiting reader cancellation', async () => {
    const data = await fixture();
    const hungRead =
      deferred<ReadableStreamReadResult<Uint8Array>>();
    const hungCancel = new Promise<void>(() => undefined);
    const artifactResponse = controlledBodyResponse({
      cancel: () => hungCancel,
      contentLength: data.artifactBytes.byteLength,
      contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
      firstRead: hungRead.promise,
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
    const outcome = await Promise.race([
      download.then(
        () => ({ status: 'resolved' as const }),
        (error: unknown) => ({ error, status: 'rejected' as const }),
      ),
      new Promise<{ status: 'pending' }>((resolvePending) => {
        setTimeout(() => resolvePending({ status: 'pending' }), 0);
      }),
    ]);

    expect(outcome.status).toBe('rejected');
    expect('error' in outcome ? outcome.error : null)
      .toBeInstanceOf(WorkshopPrivateArtifactReadError);
    expect(artifactResponse.reader.cancel)
      .toHaveBeenCalledExactlyOnceWith(callerReason);
    expect(console.error).not.toHaveBeenCalled();
  });

  it('keeps one deadline across capability headers, body, and Blob fetch', async () => {
    const data = await fixture();
    vi.useFakeTimers();
    try {
      const capabilityHeaders = deferred<Response>();
      const capabilityBody =
        deferred<ReadableStreamReadResult<Uint8Array>>();
      const capabilityResponse = controlledBodyResponse({
        contentLength: data.capabilityBytes.byteLength,
        contentType: 'application/json',
        firstRead: capabilityBody.promise,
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

      await vi.advanceTimersByTimeAsync(40);
      capabilityHeaders.resolve(capabilityResponse.response);
      await capabilityResponse.readStarted;
      await vi.advanceTimersByTimeAsync(40);
      capabilityBody.resolve({
        done: false,
        value: data.capabilityBytes,
      });
      await blobFetchStarted.promise;
      await vi.advanceTimersByTimeAsync(19);
      expect(settled).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      await expect(outcome)
        .resolves.toBeInstanceOf(WorkshopPrivateArtifactReadError);
      expect(fetchCapability).toHaveBeenCalledOnce();
      expect(fetch).toHaveBeenCalledOnce();
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it('allows a delayed capability response within the download budget', async () => {
    const data = await fixture();
    vi.useFakeTimers();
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
      });
      const pending = client.download({
        release: data.release,
        releaseDocumentBytes: data.releaseDocumentBytes,
      });
      await capabilityFetchStarted.promise;

      await vi.advanceTimersByTimeAsync(35_000);
      capabilityHeaders.resolve(response(data.capabilityBytes, 'application/json'));
      await expect(pending).resolves.toEqual({
        release: data.release,
        releaseDocumentBytes: data.releaseDocumentBytes,
        artifactBytes: data.artifactBytes,
      });
      expect(fetch).toHaveBeenCalledOnce();
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it('enforces the deadline while a response stream read is hung', async () => {
    const data = await fixture();
    vi.useFakeTimers();
    try {
      const hungRead =
        deferred<ReadableStreamReadResult<Uint8Array>>();
      const artifactResponse = controlledBodyResponse({
        contentLength: data.artifactBytes.byteLength,
        contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
        firstRead: hungRead.promise,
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

      await vi.advanceTimersByTimeAsync(24);
      expect(artifactResponse.reader.cancel).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);

      await expect(outcome)
        .resolves.toBeInstanceOf(WorkshopPrivateArtifactReadError);
      expect(artifactResponse.reader.cancel).toHaveBeenCalledOnce();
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
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });
});

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
