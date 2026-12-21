'use client';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { fork, liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import { timerSleep } from '@daoyuan/effect-kit/timers';
import { registryArtifactDownloadApiPath } from '@daoyuan/domain/registry/artifact-download';
import { readWorkshopFailureId } from '@daoyuan/workshop-observability/support';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';
import { parseRetryAfterMilliseconds } from '@daoyuan/workshop-client/data';

import { settleBeforeAbort } from './settle-before-abort';

import { CryptoOperationError } from '@daoyuan/crypto/errors';
import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import { releaseOwnedBytes, viewsWholeBuffer } from '@daoyuan/schema/owned-bytes';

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
    /** The caller gives this download exclusive ownership through transfer to Tavern. */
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

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

// Each download aborts its own signal only with an error it created: its
// deadline or its caller's cancellation. Failure handling below annotates that
// error, so it must never be an object that another download or caller owns.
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
): Effect.Effect<T, Error> {
  return settleBeforeAbort(operation, signal, {
    abortReason,
    failureMessage: 'Workshop artifact operation failed',
  });
}

function settleFetch(
  operation: () => PromiseLike<Response>,
  signal: AbortSignal,
  stage: Extract<WorkshopPrivateArtifactReadStage, 'capability' | 'artifact'>,
): Effect.Effect<Response, Error> {
  return Effect.try({ try: operation, catch: (error) => error }).pipe(
    Effect.flatMap((response) => settleArtifactOperation(response, signal)),
    Effect.mapError((error) => (
      error instanceof WorkshopPrivateArtifactReadError
        ? error
        // The request settled without a response: nothing answered it.
        : new WorkshopPrivateArtifactReadError(
          'temporarily-unavailable',
          stage,
          { cause: error, detail: 'network' },
        )
    )),
  );
}

function sha256(
  bytes: Uint8Array,
  signal: AbortSignal,
): Effect.Effect<string, Error> {
  return Effect.suspend(() => settleArtifactOperation(digestSha256Hex(bytes), signal));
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
  if (!body) return;
  // Cancelling a body is cleanup only: its outcome changes nothing the caller
  // sees and must never extend the deadline, and a body that refuses
  // cancellation (already locked or closed) needs no further cleanup.
  fork(Effect.ignore(portStep(() => body.cancel(reason))));
}

function readBoundedBytes(
  response: Response,
  maximumBytes: number,
  signal: AbortSignal,
  stage: 'capability' | 'artifact',
): Effect.Effect<Uint8Array, unknown> {
  return Effect.suspend(() => readBoundedBody(response, maximumBytes, signal, stage));
}

function readBoundedBody(
  response: Response,
  maximumBytes: number,
  signal: AbortSignal,
  stage: 'capability' | 'artifact',
): Effect.Effect<Uint8Array, unknown> {
  // Artifact size is pinned by the release. Capabilities have a small fixed budget.
  const exactBytes = stage === 'artifact' ? maximumBytes : undefined;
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
      return Effect.fail(byteLengthFailure());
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
      return Effect.fail(byteLengthFailure());
    }
  }
  const reader = response.body?.getReader();
  if (!reader) return Effect.fail(byteLengthFailure(0));
  const bytes = new Uint8Array(maximumBytes);
  let length = 0;
  return Effect.gen(function* () {
    while (true) {
      throwIfAborted(signal);
      const result = yield* settleArtifactOperation(reader.read(), signal);
      if (result.done) break;
      if (!(result.value instanceof Uint8Array)) {
        return yield* Effect.fail(byteLengthFailure(length));
      }
      length += result.value.byteLength;
      if (length > maximumBytes) {
        return yield* Effect.fail(byteLengthFailure(length));
      }
      bytes.set(result.value, length - result.value.byteLength);
      // A fetch body hands each chunk to its reader. Free a copied artifact
      // chunk now, so the body does not stay resident beside its destination.
      if (exactBytes !== undefined) releaseOwnedBytes(result.value);
    }
  }).pipe(
    Effect.catchDefect(Effect.fail),
    Effect.catch((error) => Effect.suspend(() => {
      // The read already failed with the error below; cancelling the reader is cleanup only.
      fork(Effect.ignore(portStep(() => reader.cancel(signal.aborted ? signal.reason : error))));
      const failure = error instanceof WorkshopPrivateArtifactReadError
        ? error
        : new WorkshopPrivateArtifactReadError('temporarily-unavailable', stage, { cause: error, status: response.status });
      failure.diagnostic = {
        ...failure.diagnostic, readStage: stage, maximumBytes, receivedBytes: length,
        ...(declaredBytes === undefined ? {} : { declaredBytes }),
        ...(exactBytes === undefined ? {} : { expectedBytes: exactBytes }),
      };
      return Effect.fail(failure);
    })),
    Effect.ensuring(Effect.sync(() => { reader.releaseLock(); })),
    Effect.flatMap(() => {
      if (exactBytes !== undefined && length !== exactBytes) {
        return Effect.fail(byteLengthFailure(length));
      }
      return Effect.succeed(length === maximumBytes ? bytes : bytes.subarray(0, length));
    }),
  );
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
    download(rawInput) {
      let release: WorkshopTavernReleaseIdentityV1 | undefined;
      const controller = new AbortController();
      // A caller may abort with any object, even another download's failure,
      // so this download cancels with its own error and leaves that reason intact.
      const abortForCaller = () => controller.abort(new WorkshopPrivateArtifactReadError(
        'temporarily-unavailable',
        'transport',
        { cause: rawInput.signal?.reason, detail: 'cancelled' },
      ));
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
      return runPromise(Effect.gen(function* () {
        throwIfAborted(signal);
        release = workshopTavernReleaseIdentitySchemaV1.parse(
          rawInput.release,
        );
        if (
          !workshopTavernArtifactTransferSchemaV1.shape.releaseDocumentBytes.safeParse(rawInput.releaseDocumentBytes).success
          || release.artifact.byteLength > DYMOD_MAX_ARTIFACT_BYTES
        ) {
          return yield* Effect.fail(new WorkshopPrivateArtifactReadError('verification-failed', 'verification', { detail: 'byte-length' }));
        }
        // Transfer detaches the entire backing buffer. Isolate borrowed subviews before hashing.
        const document = rawInput.releaseDocumentBytes;
        const releaseDocumentBytes = viewsWholeBuffer(document) ? document : Uint8Array.from(document);
        if ((yield* sha256(releaseDocumentBytes, signal)) !== release.releaseDocumentSha256) {
          return yield* Effect.fail(new WorkshopPrivateArtifactReadError('verification-failed', 'verification', { detail: 'digest' }));
        }
        const canonicalUrl = new URL(
          registryArtifactDownloadApiPath(
            release.packageId,
            release.version,
          ),
          origin,
        ).toString();
        const capabilityResponse = yield* settleFetch(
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
          return yield* Effect.fail(httpFailure(capabilityResponse, 'capability', now()));
        }
        if (
          capabilityResponse.redirected
          || capabilityResponse.type === 'opaqueredirect'
          || mediaType(capabilityResponse) !== 'application/json'
        ) {
          cancelBodyBestEffort(capabilityResponse.body);
          return yield* Effect.fail(new WorkshopPrivateArtifactReadError(
            'verification-failed',
            'capability',
            { status: capabilityResponse.status, detail: 'response-format' },
          ));
        }
        const capabilityBytes = yield* readBoundedBytes(
          capabilityResponse,
          CAPABILITY_RESPONSE_MAX_BYTES,
          signal,
          'capability',
        );
        const capability = yield* Effect.try({
          try: () => {
            const capabilityInput: unknown = JSON.parse(
              utf8Decoder.decode(capabilityBytes),
            );
            return artifactDownloadCapabilityResponseCodec.decode(capabilityInput).data;
          },
          catch: (cause) => new WorkshopPrivateArtifactReadError('verification-failed', 'capability', {
            cause, status: capabilityResponse.status, detail: 'response-decode',
          }),
        });
        if (!capabilityMatchesRelease(release, capability)) {
          return yield* Effect.fail(new WorkshopPrivateArtifactReadError('verification-failed', 'capability', { detail: 'release-mismatch' }));
        }
        if (Date.parse(capability.download.validUntil) <= now()) {
          return yield* Effect.fail(new WorkshopPrivateArtifactReadError('download-expired', 'capability'));
        }

        throwIfAborted(signal);
        const artifactResponse = yield* settleFetch(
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
          return yield* Effect.fail(httpFailure(artifactResponse, 'artifact', now()));
        }
        if (
          artifactResponse.redirected
          || artifactResponse.type === 'opaqueredirect'
          || mediaType(artifactResponse)
            !== DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE
        ) {
          cancelBodyBestEffort(artifactResponse.body);
          return yield* Effect.fail(new WorkshopPrivateArtifactReadError(
            'verification-failed',
            'artifact',
            { status: artifactResponse.status, detail: 'response-format' },
          ));
        }
        const artifactBytes = yield* readBoundedBytes(
          artifactResponse,
          release.artifact.byteLength,
          signal,
          'artifact',
        );
        if ((yield* sha256(artifactBytes, signal)) !== release.artifact.sha256) {
          return yield* Effect.fail(new WorkshopPrivateArtifactReadError('verification-failed', 'verification', { detail: 'digest' }));
        }
        throwIfAborted(signal);
        return { release, releaseDocumentBytes, artifactBytes };
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.suspend(() => {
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
          return Effect.fail(failure);
        })),
        Effect.ensuring(Effect.sync(() => {
          deadline.interruptUnsafe();
          rawInput.signal?.removeEventListener('abort', abortForCaller);
        })),
      ));
    },
  });
}
