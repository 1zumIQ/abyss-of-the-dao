'use client';

import { WorkshopCryptoError, digestWorkshopSha256 } from '@daoyuan/catalog/embed/protocol/workshop-crypto';

import {
  workshopTavernArtifactTransferSchemaV1,
  workshopTavernReleaseIdentitySchemaV1,
  type WorkshopTavernArtifactTransferV1,
  type WorkshopTavernReleaseIdentityV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';

import {
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
  DYMOD_MAX_ARTIFACT_BYTES,
} from '@/modules/dymod/domain';
import {
  artifactDownloadCapabilityResponseCodec,
  registryArtifactDownloadApiPath,
} from '@/modules/registry/domain';

import {
  WorkshopPrivateArtifactReadError,
  type WorkshopPrivateArtifactReadFailureReason,
  type WorkshopPrivateArtifactReadStage,
} from './workshop-preview-errors';

export { WorkshopPrivateArtifactReadError } from './workshop-preview-errors';

const CAPABILITY_RESPONSE_MAX_BYTES = 16 * 1_024;
const PRIVATE_ARTIFACT_DOWNLOAD_DEADLINE_MS = 30_000;

export type WorkshopArtifactCapabilityFetch = (
  input: string | URL,
  init: RequestInit,
) => Promise<Response>;

export type WorkshopPrivateArtifactFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export type WorkshopPrivateArtifactClient = Readonly<{
  download(input: Readonly<{
    release: WorkshopTavernReleaseIdentityV1;
    releaseDocumentBytes: Uint8Array;
    signal?: AbortSignal;
  }>): Promise<WorkshopTavernArtifactTransferV1>;
}>;

function exactOrigin(value: string): string {
  try {
    const url = new URL(value);
    if (
      (url.protocol !== 'https:' && url.protocol !== 'http:')
      || url.origin !== value
      || url.username !== ''
      || url.password !== ''
    ) {
      throw new TypeError();
    }
    return url.origin;
  } catch {
    throw new WorkshopPrivateArtifactReadError();
  }
}

function fetchPort(
  candidate: WorkshopPrivateArtifactFetch | undefined,
): WorkshopPrivateArtifactFetch {
  if (candidate) return candidate;
  if (typeof globalThis.fetch !== 'function') {
    throw new WorkshopPrivateArtifactReadError('temporarily-unavailable');
  }
  return globalThis.fetch.bind(globalThis);
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes]
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('');
}

function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof WorkshopPrivateArtifactReadError
    ? signal.reason
    : new WorkshopPrivateArtifactReadError('temporarily-unavailable');
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw abortReason(signal);
}

function settleBeforeAbort<T>(
  operation: PromiseLike<T>,
  signal: AbortSignal,
): Promise<T> {
  if (signal.aborted) return Promise.reject(abortReason(signal));
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const finish = (
      settle: (value: T | PromiseLike<T>) => void,
      value: T | PromiseLike<T>,
    ) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      settle(value);
    };
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      reject(
        error instanceof Error
          ? error
          : new WorkshopPrivateArtifactReadError(),
      );
    };
    const onAbort = () => fail(abortReason(signal));
    signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(operation).then(
      (value) => finish(resolve, value),
      fail,
    );
  });
}

async function settleFetch(
  operation: PromiseLike<Response>,
  signal: AbortSignal,
  stage: Extract<WorkshopPrivateArtifactReadStage, 'capability' | 'artifact'>,
): Promise<Response> {
  try {
    return await settleBeforeAbort(operation, signal);
  } catch (error) {
    if (error instanceof WorkshopPrivateArtifactReadError) throw error;
    throw new WorkshopPrivateArtifactReadError(
      'temporarily-unavailable',
      stage,
    );
  }
}

async function sha256(
  bytes: Uint8Array,
  signal: AbortSignal,
): Promise<string> {
  return bytesToHex(new Uint8Array(
    await settleBeforeAbort(
      digestWorkshopSha256(bytes),
      signal,
    ),
  ));
}

function mediaType(response: Response): string | null {
  return response.headers.get('content-type')
    ?.split(';', 1)[0]
    ?.trim()
    .toLowerCase() ?? null;
}

function capabilityFailureReason(
  status: number,
): WorkshopPrivateArtifactReadFailureReason {
  if (status === 401 || status === 403) return 'authorization-required';
  if (status === 429 || status >= 500) return 'temporarily-unavailable';
  return 'verification-failed';
}

function cancelBodyBestEffort(
  body: ReadableStream<Uint8Array> | null,
  reason?: unknown,
): void {
  try {
    void body?.cancel(reason).catch(() => undefined);
  } catch {
    // Cancellation is cleanup only and must never extend the caller deadline.
  }
}

function cancelReaderBestEffort(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  reason?: unknown,
): void {
  try {
    void reader.cancel(reason).catch(() => undefined);
  } catch {
    // Non-conforming stream cleanup must not replace the safe public failure.
  }
}

async function readBoundedBytes(
  response: Response,
  maximumBytes: number,
  signal: AbortSignal,
  exactBytes?: number,
): Promise<Uint8Array> {
  const contentLength = response.headers.get('content-length');
  const contentEncoding = response.headers.get('content-encoding')
    ?.trim()
    .toLowerCase();
  if (contentLength !== null) {
    if (!/^(?:0|[1-9][0-9]*)$/u.test(contentLength)) {
      throw new WorkshopPrivateArtifactReadError();
    }
    const parsed = Number(contentLength);
    if (
      !Number.isSafeInteger(parsed)
      || parsed > maximumBytes
      || (
        exactBytes !== undefined
        && (
          contentEncoding === undefined
          || contentEncoding === ''
          || contentEncoding === 'identity'
        )
        && parsed !== exactBytes
      )
    ) {
      cancelBodyBestEffort(response.body);
      throw new WorkshopPrivateArtifactReadError();
    }
  }
  const reader = response.body?.getReader();
  if (!reader) throw new WorkshopPrivateArtifactReadError();
  const chunks: Uint8Array[] = [];
  let length = 0;
  let releaseReaderSynchronously = true;
  try {
    while (true) {
      throwIfAborted(signal);
      const read = reader.read();
      let result: ReadableStreamReadResult<Uint8Array>;
      try {
        result = await settleBeforeAbort(read, signal);
      } catch (error) {
        releaseReaderSynchronously = false;
        cancelReaderBestEffort(reader, signal.reason);
        void read.then(
          () => undefined,
          () => undefined,
        ).then(() => {
          try {
            reader.releaseLock();
          } catch {
            // The body owns cleanup after a non-conforming pending read.
          }
        });
        throw error;
      }
      if (result.done) break;
      if (!(result.value instanceof Uint8Array)) {
        throw new WorkshopPrivateArtifactReadError();
      }
      length += result.value.byteLength;
      if (length > maximumBytes) {
        throw new WorkshopPrivateArtifactReadError();
      }
      chunks.push(Uint8Array.from(result.value));
    }
  } catch (error) {
    if (releaseReaderSynchronously) {
      cancelReaderBestEffort(reader);
    }
    if (error instanceof WorkshopPrivateArtifactReadError) throw error;
    throw new WorkshopPrivateArtifactReadError('temporarily-unavailable');
  } finally {
    if (releaseReaderSynchronously) reader.releaseLock();
  }
  if (exactBytes !== undefined && length !== exactBytes) {
    throw new WorkshopPrivateArtifactReadError();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function capabilityMatchesRelease(
  release: WorkshopTavernReleaseIdentityV1,
  capability: ReturnType<
    typeof artifactDownloadCapabilityResponseCodec.decode
  >['data'],
): boolean {
  return capability.packageId === release.packageId
    && capability.version === release.version
    && capability.artifact.sha256 === release.artifact.sha256
    && capability.artifact.byteLength === release.artifact.byteLength
    && capability.artifact.mediaType === release.artifact.mediaType;
}

export function createWorkshopPrivateArtifactClient(options: Readonly<{
  origin?: string;
  fetch?: WorkshopPrivateArtifactFetch;
  fetchCapability: WorkshopArtifactCapabilityFetch;
  now?: () => number;
  deadlineMilliseconds?: number;
}>): WorkshopPrivateArtifactClient {
  const origin = exactOrigin(
    options.origin
      ?? (typeof location === 'undefined' ? '' : location.origin),
  );
  const requestFetch = fetchPort(options.fetch);
  const now = options.now ?? Date.now;
  const deadlineMilliseconds = options.deadlineMilliseconds
    ?? PRIVATE_ARTIFACT_DOWNLOAD_DEADLINE_MS;
  if (
    !Number.isFinite(deadlineMilliseconds)
    || deadlineMilliseconds <= 0
  ) {
    throw new WorkshopPrivateArtifactReadError();
  }

  return Object.freeze({
    async download(rawInput) {
      const controller = new AbortController();
      const abortForCaller = () => controller.abort(rawInput.signal?.reason);
      if (rawInput.signal?.aborted) abortForCaller();
      else {
        rawInput.signal?.addEventListener('abort', abortForCaller, {
          once: true,
        });
      }
      const deadline = setTimeout(
        () => controller.abort(
          new WorkshopPrivateArtifactReadError('temporarily-unavailable'),
        ),
        deadlineMilliseconds,
      );
      const signal = controller.signal;
      try {
        throwIfAborted(signal);
        const release = workshopTavernReleaseIdentitySchemaV1.parse(
          rawInput.release,
        );
        if (
          !(rawInput.releaseDocumentBytes instanceof Uint8Array)
          || release.artifact.byteLength > DYMOD_MAX_ARTIFACT_BYTES
          || await sha256(rawInput.releaseDocumentBytes, signal)
            !== release.releaseDocumentSha256
        ) {
          throw new WorkshopPrivateArtifactReadError();
        }
        const canonicalUrl = new URL(
          registryArtifactDownloadApiPath(
            release.packageId,
            release.version,
          ),
          origin,
        ).toString();
        const capabilityResponse = await settleFetch(
          options.fetchCapability(canonicalUrl, {
            method: 'GET',
            credentials: 'include',
            redirect: 'error',
            referrerPolicy: 'no-referrer',
            cache: 'no-store',
            signal,
            headers: { Accept: 'application/json' },
          }),
          signal,
          'capability',
        );
        if (!capabilityResponse.ok || capabilityResponse.status !== 200) {
          cancelBodyBestEffort(capabilityResponse.body);
          throw new WorkshopPrivateArtifactReadError(
            capabilityFailureReason(capabilityResponse.status),
            'capability',
          );
        }
        if (
          capabilityResponse.redirected
          || capabilityResponse.type === 'opaqueredirect'
          || mediaType(capabilityResponse) !== 'application/json'
        ) {
          cancelBodyBestEffort(capabilityResponse.body);
          throw new WorkshopPrivateArtifactReadError(
            'verification-failed',
            'capability',
          );
        }
        const capabilityBytes = await readBoundedBytes(
          capabilityResponse,
          CAPABILITY_RESPONSE_MAX_BYTES,
          signal,
        );
        let capabilityInput: unknown;
        try {
          capabilityInput = JSON.parse(
            new TextDecoder('utf-8', { fatal: true }).decode(capabilityBytes),
          );
        } catch {
          throw new WorkshopPrivateArtifactReadError();
        }
        const capability =
          artifactDownloadCapabilityResponseCodec.decode(capabilityInput).data;
        if (
          !capabilityMatchesRelease(release, capability)
          || Date.parse(capability.download.validUntil) <= now()
        ) {
          throw new WorkshopPrivateArtifactReadError();
        }

        throwIfAborted(signal);
        const artifactResponse = await settleFetch(
          requestFetch(
            new Request(capability.download.url, {
              method: 'GET',
              credentials: 'omit',
              redirect: 'error',
              referrerPolicy: 'no-referrer',
              cache: 'no-store',
              signal,
              headers: {
                Accept: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
              },
            }),
          ),
          signal,
          'artifact',
        );
        if (!artifactResponse.ok || artifactResponse.status !== 200) {
          cancelBodyBestEffort(artifactResponse.body);
          throw new WorkshopPrivateArtifactReadError(
            'temporarily-unavailable',
            'artifact',
          );
        }
        if (
          artifactResponse.redirected
          || artifactResponse.type === 'opaqueredirect'
          || mediaType(artifactResponse)
            !== DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE
        ) {
          cancelBodyBestEffort(artifactResponse.body);
          throw new WorkshopPrivateArtifactReadError(
            'verification-failed',
            'artifact',
          );
        }
        const artifactBytes = await readBoundedBytes(
          artifactResponse,
          release.artifact.byteLength,
          signal,
          release.artifact.byteLength,
        );
        if (await sha256(artifactBytes, signal) !== release.artifact.sha256) {
          throw new WorkshopPrivateArtifactReadError();
        }
        throwIfAborted(signal);
        return workshopTavernArtifactTransferSchemaV1.parse({
          release,
          releaseDocumentBytes: Uint8Array.from(
            rawInput.releaseDocumentBytes,
          ),
          artifactBytes,
        });
      } catch (error) {
        if (error instanceof WorkshopPrivateArtifactReadError || error instanceof WorkshopCryptoError) throw error;
        throw new WorkshopPrivateArtifactReadError();
      } finally {
        clearTimeout(deadline);
        rawInput.signal?.removeEventListener('abort', abortForCaller);
      }
    },
  });
}
