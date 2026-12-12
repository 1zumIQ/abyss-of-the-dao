'use client';

import * as Effect from 'effect/Effect';

import { fork, liveRunner, type EffectRunner } from '@daoyuan/effect-kit/run';
import { timerSleep } from '@daoyuan/effect-kit/timers';
import { registryArtifactDownloadApiPath } from '@daoyuan/domain/registry/artifact-download';
import { readWorkshopFailureId } from '@daoyuan/workshop-observability/support';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';
import { parseRetryAfterMilliseconds } from '@daoyuan/workshop-client/data';

import { settleBeforeAbort } from './settle-before-abort';

import { CryptoOperationError } from '@daoyuan/crypto/errors';
import { digestSha256 } from '@daoyuan/crypto/sha256';

import {
  workshopTavernArtifactTransferSchemaV1,
  workshopTavernReleaseIdentitySchemaV1,
  type WorkshopTavernArtifactTransferV1,
  type WorkshopTavernReleaseIdentityV1,
} from '@daoyuan/domain/tavern';

import {
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
} from '@daoyuan/domain/dymod/media-types';
import {
  DYMOD_MAX_ARTIFACT_BYTES,
} from '@daoyuan/domain/dymod/build-profile';
import {
  artifactDownloadCapabilityResponseCodec,
} from '@daoyuan/domain/registry/artifact-download';


import {
  isReportableWorkshopPrivateArtifactFailure,
  WorkshopPrivateArtifactReadError,
  type WorkshopPrivateArtifactReadFailureReason,
  type WorkshopPrivateArtifactReadStage,
} from './errors';

const CAPABILITY_RESPONSE_MAX_BYTES = 16 * 1_024;
const PRIVATE_ARTIFACT_DOWNLOAD_DEADLINE_MS = 60_000;

export type WorkshopArtifactCapabilityFetch = (
  input: string | URL,
  init: RequestInit,
) => Promise<Response>;

type WorkshopPrivateArtifactFetch = (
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
  } catch (cause) {
    throw new WorkshopPrivateArtifactReadError('verification-failed', 'transport', { cause });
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

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof WorkshopPrivateArtifactReadError
    ? signal.reason
    : new WorkshopPrivateArtifactReadError('temporarily-unavailable', 'transport', { cause: signal.reason });
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw abortReason(signal);
}

function settleArtifactOperation<T>(
  operation: PromiseLike<T>,
  signal: AbortSignal,
): Promise<T> {
  return settleBeforeAbort(operation, signal, {
    abortReason,
    failureMessage: 'Workshop artifact operation failed',
  });
}

async function settleFetch(
  operation: () => PromiseLike<Response>,
  signal: AbortSignal,
  stage: Extract<WorkshopPrivateArtifactReadStage, 'capability' | 'artifact'>,
): Promise<Response> {
  try {
    return await settleArtifactOperation(operation(), signal);
  } catch (error) {
    if (error instanceof WorkshopPrivateArtifactReadError) throw error;
    throw new WorkshopPrivateArtifactReadError(
      'temporarily-unavailable',
      stage,
      { cause: error },
    );
  }
}

async function sha256(
  bytes: Uint8Array,
  signal: AbortSignal,
): Promise<string> {
  return bytesToHex(new Uint8Array(
    await settleArtifactOperation(
      digestSha256(bytes),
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

function httpFailure(
  response: Response,
  stage: 'capability' | 'artifact',
  now: number,
): WorkshopPrivateArtifactReadError {
  const status = response.status;
  let reason: WorkshopPrivateArtifactReadFailureReason = 'verification-failed';
  if (status === 429) reason = 'rate-limited';
  else if (status === 401 || status === 403) {
    reason = stage === 'artifact' ? 'download-expired'
      : status === 401 ? 'authorization-required' : 'permission-denied';
  } else if (status === 404 || status === 410) {
    // The capability hop is the authority on release availability. Once it
    // admitted the exact release, a missing signed object is a delivery failure.
    reason = stage === 'capability' ? 'release-unavailable' : 'temporarily-unavailable';
  } else if (status === 408 || status >= 500) reason = 'temporarily-unavailable';
  const retryAfter = parseRetryAfterMilliseconds(response.headers.get('Retry-After'), now);
  return new WorkshopPrivateArtifactReadError(reason, stage, {
    status,
    // The signed storage host is not a Workshop report origin.
    failureId: stage === 'capability' ? readWorkshopFailureId(response.headers) : null,
    retryAfterMilliseconds: retryAfter !== null && Number.isSafeInteger(retryAfter)
      && retryAfter >= 0 ? retryAfter : null,
    detail: 'http',
  });
}

/**
 * Safe report labels: the failing step, its reason and the response status.
 * Never the capability URL, its headers or a cause's text.
 */
function privateArtifactFailureProjection(failure: WorkshopPrivateArtifactReadError) {
  return {
    kind: failure.name,
    code: failure.code,
    reason: failure.reason,
    phase: failure.stage,
    ...(failure.detail === undefined ? {} : { classification: failure.detail }),
    ...(failure.status !== null && failure.status >= 100 && failure.status <= 599
      ? { providerStatus: failure.status } : {}),
  };
}

function cancelBodyBestEffort(
  body: ReadableStream<Uint8Array> | null,
  reason?: unknown,
): void {
  try {
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- cancelling a body is cleanup only; its outcome changes nothing the caller sees and must never extend the deadline
    void body?.cancel(reason).catch(() => undefined);
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- a body that refuses cancellation (already locked or closed) needs no further cleanup
  } catch {}
}

async function readBoundedBytes(
  response: Response,
  maximumBytes: number,
  signal: AbortSignal,
  stage: 'capability' | 'artifact',
  exactBytes?: number,
): Promise<Uint8Array> {
  let declaredBytes: number | undefined;
  const byteLengthFailure = (receivedBytes?: number): WorkshopPrivateArtifactReadError => (
    new WorkshopPrivateArtifactReadError('verification-failed', stage, {
      status: response.status,
      detail: 'byte-length',
      diagnostic: {
        maximumBytes,
        ...(declaredBytes === undefined ? {} : { declaredBytes }),
        ...(exactBytes === undefined ? {} : { expectedBytes: exactBytes }),
        ...(receivedBytes === undefined ? {} : { receivedBytes }),
      },
    })
  );
  const contentLength = response.headers.get('content-length');
  const contentEncoding = response.headers.get('content-encoding')
    ?.trim()
    .toLowerCase();
  if (contentLength !== null) {
    if (!/^(?:0|[1-9][0-9]*)$/u.test(contentLength)) {
      cancelBodyBestEffort(response.body);
      throw byteLengthFailure();
    }
    const parsed = Number(contentLength);
    if (Number.isSafeInteger(parsed)) declaredBytes = parsed;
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
      throw byteLengthFailure();
    }
  }
  const reader = response.body?.getReader();
  if (!reader) throw byteLengthFailure(0);
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      throwIfAborted(signal);
      const result = await settleArtifactOperation(reader.read(), signal);
      if (result.done) break;
      if (!(result.value instanceof Uint8Array)) {
        throw byteLengthFailure(length);
      }
      length += result.value.byteLength;
      if (length > maximumBytes) {
        throw byteLengthFailure(length);
      }
      chunks.push(Uint8Array.from(result.value));
    }
  } catch (error) {
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- the read already failed with the error thrown below; cancelling the reader is cleanup only
    void reader.cancel(signal.aborted ? signal.reason : error).catch(() => undefined);
    const failure = error instanceof WorkshopPrivateArtifactReadError
      ? error
      : new WorkshopPrivateArtifactReadError('temporarily-unavailable', stage, { cause: error, status: response.status });
    failure.diagnostic = {
      ...failure.diagnostic, readStage: stage, maximumBytes, receivedBytes: length,
      ...(declaredBytes === undefined ? {} : { declaredBytes }),
      ...(exactBytes === undefined ? {} : { expectedBytes: exactBytes }),
    };
    throw failure;
  } finally {
    reader.releaseLock();
  }
  if (exactBytes !== undefined && length !== exactBytes) {
    throw byteLengthFailure(length);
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
  /** Runs the download deadline; tests pass a runner with a virtual clock. */
  runner?: EffectRunner;
}>): WorkshopPrivateArtifactClient {
  const origin = exactOrigin(
    options.origin
      ?? (typeof location === 'undefined' ? '' : location.origin),
  );
  const requestFetch = fetchPort(options.fetch);
  const now = options.now ?? Date.now;
  const runner = options.runner ?? liveRunner;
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
      let release: WorkshopTavernReleaseIdentityV1 | undefined;
      const controller = new AbortController();
      const abortForCaller = () => controller.abort(rawInput.signal?.reason);
      if (rawInput.signal?.aborted) abortForCaller();
      else {
        rawInput.signal?.addEventListener('abort', abortForCaller, {
          once: true,
        });
      }
      // One deadline covers both hops, their bodies and the digests; it
      // aborts the download's signal with the failure the caller sees.
      const deadline = fork(timerSleep(deadlineMilliseconds).pipe(
        Effect.andThen(Effect.sync(() => {
          controller.abort(new WorkshopPrivateArtifactReadError('temporarily-unavailable', 'transport', {
            diagnostic: { deadlineMs: deadlineMilliseconds },
          }));
        })),
        Effect.withSpan('previewer.download-artifact-deadline'),
      ), { runner });
      const signal = controller.signal;
      try {
        throwIfAborted(signal);
        release = workshopTavernReleaseIdentitySchemaV1.parse(
          rawInput.release,
        );
        if (
          !(rawInput.releaseDocumentBytes instanceof Uint8Array)
          || release.artifact.byteLength > DYMOD_MAX_ARTIFACT_BYTES
        ) {
          throw new WorkshopPrivateArtifactReadError('verification-failed', 'verification', { detail: 'byte-length' });
        }
        if (await sha256(rawInput.releaseDocumentBytes, signal) !== release.releaseDocumentSha256) {
          throw new WorkshopPrivateArtifactReadError('verification-failed', 'verification', { detail: 'digest' });
        }
        const canonicalUrl = new URL(
          registryArtifactDownloadApiPath(
            release.packageId,
            release.version,
          ),
          origin,
        ).toString();
        const capabilityResponse = await settleFetch(
          () => options.fetchCapability(canonicalUrl, {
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
          throw httpFailure(capabilityResponse, 'capability', now());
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
            { status: capabilityResponse.status, detail: 'response-format' },
          );
        }
        const capabilityBytes = await readBoundedBytes(
          capabilityResponse,
          CAPABILITY_RESPONSE_MAX_BYTES,
          signal,
          'capability',
        );
        let capability: ReturnType<typeof artifactDownloadCapabilityResponseCodec.decode>['data'];
        try {
          const capabilityInput: unknown = JSON.parse(
            utf8Decoder.decode(capabilityBytes),
          );
          capability = artifactDownloadCapabilityResponseCodec.decode(capabilityInput).data;
        } catch (cause) {
          throw new WorkshopPrivateArtifactReadError('verification-failed', 'capability', {
            cause, status: capabilityResponse.status, detail: 'response-decode',
          });
        }
        if (!capabilityMatchesRelease(release, capability)) {
          throw new WorkshopPrivateArtifactReadError('verification-failed', 'capability', { detail: 'release-mismatch' });
        }
        if (Date.parse(capability.download.validUntil) <= now()) {
          throw new WorkshopPrivateArtifactReadError('download-expired', 'capability');
        }

        throwIfAborted(signal);
        const artifactResponse = await settleFetch(
          () => requestFetch(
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
          throw httpFailure(artifactResponse, 'artifact', now());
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
            { status: artifactResponse.status, detail: 'response-format' },
          );
        }
        const artifactBytes = await readBoundedBytes(
          artifactResponse,
          release.artifact.byteLength,
          signal,
          'artifact',
          release.artifact.byteLength,
        );
        if (await sha256(artifactBytes, signal) !== release.artifact.sha256) {
          throw new WorkshopPrivateArtifactReadError('verification-failed', 'verification', { detail: 'digest' });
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
        const failure = error instanceof WorkshopPrivateArtifactReadError || error instanceof CryptoOperationError
          ? error
          : new WorkshopPrivateArtifactReadError('verification-failed', 'verification', { cause: error });
        if (failure instanceof WorkshopPrivateArtifactReadError && release !== undefined) {
          failure.diagnostic = {
            ...failure.diagnostic,
            packageId: release.packageId,
            version: release.version,
            artifactBytes: release.artifact.byteLength,
            ...(rawInput.releaseDocumentBytes instanceof Uint8Array
              ? { releaseDocumentBytes: rawInput.releaseDocumentBytes.byteLength } : {}),
          };
        }
        if (!rawInput.signal?.aborted && (
          failure instanceof CryptoOperationError || isReportableWorkshopPrivateArtifactFailure(failure)
        )) {
          const failureId = reportWorkshopClientFailure(failure, {
            subsystem: 'session', operation: 'download_artifact',
            ...(failure instanceof WorkshopPrivateArtifactReadError ? {
              errorProjection: privateArtifactFailureProjection(failure),
              ...(failure.failureId ? { failureId: failure.failureId } : {}),
            } : {}),
          });
          if (failure instanceof WorkshopPrivateArtifactReadError) failure.failureId ??= failureId;
        }
        throw failure;
      } finally {
        deadline.interruptUnsafe();
        rawInput.signal?.removeEventListener('abort', abortForCaller);
      }
    },
  });
}
