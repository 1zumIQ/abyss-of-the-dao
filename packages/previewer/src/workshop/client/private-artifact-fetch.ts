'use client';

import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Schedule from 'effect/Schedule';

import { untilAborted } from '@daoyuan/effect-kit/dom';
import { portStep, withExchangeSignal } from '@daoyuan/effect-kit/ports';
import { fork, liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import { readFailureIdHeader } from '@daoyuan/monitoring/failure-reference';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';
import { parseRetryAfterMilliseconds } from '@daoyuan/workshop-client/data';
import { declaredLengthApplies } from '@daoyuan/workshop-client/response/declared-length';

import { CryptoOperationError } from '@daoyuan/crypto/errors';
import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import { releaseOwnedBytes, viewsWholeBuffer } from '@daoyuan/schema/owned-bytes';

import type {
  WorkshopTavernArtifactTransferV1,
  WorkshopTavernReleaseIdentityV1,
} from '@daoyuan/domain/tavern';

import {
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
} from '@daoyuan/domain/dymod/media-types';
import {
  DYMOD_MAX_ARTIFACT_BYTES,
} from '@daoyuan/domain/dymod/build-profile';
import {
  artifactDownloadCapabilityResponseCodec,
  registryArtifactDownloadApiPath,
  type ArtifactDownloadCapabilityResponseDataV1,
} from '@daoyuan/domain/registry/artifact-download';
import { parseHttpOrigin } from '@daoyuan/schema/origin';

import {
  isReportableWorkshopPrivateArtifactFailure,
  projectWorkshopPrivateArtifactFailure,
  WorkshopPrivateArtifactReadError,
  type WorkshopPrivateArtifactReadFailureReason,
  type WorkshopPrivateArtifactReadStage,
} from './errors';
import { startIdleDeadline } from './settle-before-abort';
import type { WorkshopArtifactDownload } from './tavern-apply-client';

const CAPABILITY_RESPONSE_MAX_BYTES = 16 * 1_024;
const PRIVATE_ARTIFACT_IDLE_MS = 60_000;
const artifactBackoff = Schedule.exponential('500 millis').pipe(Schedule.jittered);

export type WorkshopArtifactCapabilityFetch = (
  input: string | URL,
  init: RequestInit,
) => Promise<Response>;

type WorkshopPrivateArtifactFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export type WorkshopPrivateArtifactClient = Readonly<{
  download(input: WorkshopArtifactDownload & Readonly<{
    signal?: AbortSignal;
    /** Keeps the enclosing preparation alive while bytes arrive. */
    onProgress?: () => void;
  }>): Promise<WorkshopTavernArtifactTransferV1>;
}>;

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

type ReadStage = Extract<WorkshopPrivateArtifactReadStage, 'capability' | 'artifact'>;

type DownloadExchange = Readonly<{
  signal: AbortSignal;
  progress: () => void;
  interruption: () => WorkshopPrivateArtifactReadError | undefined;
}>;

function verifyDigest(bytes: Uint8Array, expected: string) {
  return portStep(() => digestSha256Hex(bytes), (cause) => (
    cause instanceof CryptoOperationError ? cause : undefined
  )).pipe(Effect.flatMap((actual) => actual === expected ? Effect.void : Effect.fail(
    new WorkshopPrivateArtifactReadError('verification-failed', 'verification', { detail: 'digest' }),
  )));
}

function mediaType(response: Response): string | null {
  return response.headers.get('content-type')
    ?.split(';', 1)[0]
    ?.trim()
    .toLowerCase() ?? null;
}

function isTransientHttpStatus(status: number | null): boolean {
  return status !== null && (status === 408 || status >= 500);
}

function httpFailure(
  response: Response,
  stage: ReadStage,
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
  } else if (isTransientHttpStatus(status)) reason = 'temporarily-unavailable';
  const retryAfter = parseRetryAfterMilliseconds(response.headers.get('Retry-After'), now);
  return new WorkshopPrivateArtifactReadError(reason, stage, {
    status,
    // The signed storage host is not a Workshop report origin.
    failureId: stage === 'capability' ? readFailureIdHeader(response.headers) : null,
    retryAfterMilliseconds: retryAfter !== null && Number.isSafeInteger(retryAfter)
      && retryAfter >= 0 ? retryAfter : null,
    detail: 'http',
  });
}

function cancelBodyBestEffort(
  body: Pick<ReadableStream<Uint8Array>, 'cancel'> | null,
  reason?: unknown,
): void {
  if (!body) return;
  // Cancelling a body is cleanup only: its outcome changes nothing the caller
  // sees and must never extend the deadline, and a body that refuses
  // cancellation (already locked or closed) needs no further cleanup.
  fork(Effect.ignore(portStep(() => body.cancel(reason))));
}

const fetchBytes = Effect.fn('previewer.fetch-artifact-bytes')(function* (
  exchange: DownloadExchange,
  stage: ReadStage,
  request: (signal: AbortSignal) => Promise<Response>,
  maximumBytes: number,
  now: () => number,
) {
  const response = yield* portStep(() => request(exchange.signal), (cause) => (
    new WorkshopPrivateArtifactReadError('temporarily-unavailable', stage, { cause, detail: 'network' })
  ));
  if (response.status !== 200) {
    cancelBodyBestEffort(response.body);
    return yield* Effect.fail(httpFailure(response, stage, now()));
  }
  const expectedType = stage === 'capability' ? 'application/json' : DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE;
  if (response.redirected || response.type === 'opaqueredirect' || mediaType(response) !== expectedType) {
    cancelBodyBestEffort(response.body);
    return yield* Effect.fail(new WorkshopPrivateArtifactReadError('verification-failed', stage, {
      status: response.status, detail: 'response-format',
    }));
  }
  return yield* readBoundedBody(response, maximumBytes, exchange, stage);
});

function readBoundedBody(
  response: Response,
  maximumBytes: number,
  exchange: DownloadExchange,
  stage: ReadStage,
): Effect.Effect<Uint8Array, WorkshopPrivateArtifactReadError> {
  // Artifact size is pinned by the release. Capabilities have a small fixed budget.
  const exactBytes = stage === 'artifact' ? maximumBytes : undefined;
  let declaredBytes: number | undefined;
  const byteCounts = (receivedBytes?: number) => ({
    maximumBytes,
    ...(declaredBytes === undefined ? {} : { declaredBytes }),
    ...(exactBytes === undefined ? {} : { expectedBytes: exactBytes }),
    ...(receivedBytes === undefined ? {} : { receivedBytes }),
  });
  const byteLengthFailure = (receivedBytes?: number) => (
    new WorkshopPrivateArtifactReadError('verification-failed', stage, {
      status: response.status, detail: 'byte-length', diagnostic: byteCounts(receivedBytes),
    })
  );
  const contentLength = response.headers.get('content-length');
  if (contentLength !== null) {
    const parsed = /^(?:0|[1-9][0-9]*)$/u.test(contentLength) ? Number(contentLength) : NaN;
    if (Number.isSafeInteger(parsed)) declaredBytes = parsed;
    if (
      declaredBytes === undefined
      || declaredBytes > maximumBytes
      || (
        exactBytes !== undefined
        && declaredBytes !== exactBytes
        && declaredLengthApplies(response, declaredBytes, exactBytes)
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
  const stop = (failure: WorkshopPrivateArtifactReadError | undefined) => {
    cancelBodyBestEffort(reader, failure);
    if (failure) {
      failure.diagnostic = { ...failure.diagnostic, readStage: stage, ...byteCounts(length) };
    }
    releaseOwnedBytes(bytes);
  };
  return Effect.gen(function* () {
    while (true) {
      const result = yield* portStep(() => reader.read(), (cause) => (
        new WorkshopPrivateArtifactReadError('temporarily-unavailable', stage, { cause, status: response.status })
      ));
      if (result.done) break;
      if (!(result.value instanceof Uint8Array)) {
        return yield* Effect.fail(byteLengthFailure(length));
      }
      length += result.value.byteLength;
      if (length > maximumBytes) {
        return yield* Effect.fail(byteLengthFailure(length));
      }
      bytes.set(result.value, length - result.value.byteLength);
      if (result.value.byteLength > 0) exchange.progress();
      // A fetch body hands each chunk to its reader. Free a copied artifact
      // chunk now, so the body does not stay resident beside its destination.
      if (exactBytes !== undefined) releaseOwnedBytes(result.value);
    }
    if (exactBytes !== undefined && length !== exactBytes) {
      return yield* Effect.fail(byteLengthFailure(length));
    }
    return length === maximumBytes ? bytes : bytes.subarray(0, length);
  }).pipe(
    Effect.tapError((failure) => Effect.sync(() => { stop(failure); })),
    Effect.onInterrupt(() => Effect.sync(() => { stop(exchange.interruption()); })),
    Effect.ensuring(Effect.sync(() => { reader.releaseLock(); })),
  );
}

function capabilityMatchesRelease(
  release: WorkshopTavernReleaseIdentityV1,
  capability: ArtifactDownloadCapabilityResponseDataV1,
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
  /** Runs the idle deadline and retry schedule on the same clock. */
  runner?: EffectRunner;
}>): WorkshopPrivateArtifactClient {
  const origin = parseHttpOrigin(
    options.origin
      ?? (typeof location === 'undefined' ? undefined : location.origin),
  )?.origin;
  if (origin === undefined) throw new WorkshopPrivateArtifactReadError('verification-failed', 'transport');
  const requestFetch = fetchPort(options.fetch);
  const now = options.now ?? Date.now;
  const runner = options.runner ?? liveRunner;
  const deadlineMilliseconds = options.deadlineMilliseconds
    ?? PRIVATE_ARTIFACT_IDLE_MS;
  if (
    !Number.isFinite(deadlineMilliseconds)
    || deadlineMilliseconds <= 0
  ) {
    throw new WorkshopPrivateArtifactReadError();
  }

  const download = Effect.fn('previewer.download-artifact')(function* (
    input: Parameters<WorkshopPrivateArtifactClient['download']>[0],
  ) {
    // The session decoded the release and bounded its document at the Worker boundary.
    const { release, releaseDocumentBytes: document } = input;
    // Only the interrupted read annotates this download's own failure, never a sibling's.
    let interrupted: WorkshopPrivateArtifactReadError | undefined;
    function exchange<A, E>(work: (active: DownloadExchange) => Effect.Effect<A, E>) {
      return Effect.suspend(() => {
        const timeout = Deferred.makeUnsafe<never, WorkshopPrivateArtifactReadError>();
        const idle = startIdleDeadline(runner, deadlineMilliseconds, () => {
          interrupted = new WorkshopPrivateArtifactReadError('temporarily-unavailable', 'transport', {
            diagnostic: { deadlineMs: deadlineMilliseconds },
          });
          Deferred.doneUnsafe(timeout, Effect.fail(interrupted));
        });
        const progress = () => {
          idle.progress();
          input.onProgress?.();
        };
        return Effect.raceFirst(
          withExchangeSignal((signal) => work({ signal, progress, interruption: () => interrupted })),
          Deferred.await(timeout),
        ).pipe(Effect.ensuring(Effect.sync(idle.close)));
      });
    }

    const transfer = Effect.gen(function* () {
      if (release.artifact.byteLength > DYMOD_MAX_ARTIFACT_BYTES) {
        return yield* Effect.fail(new WorkshopPrivateArtifactReadError('verification-failed', 'verification', { detail: 'byte-length' }));
      }
      const canonicalUrl = yield* Effect.try({
        try: () => new URL(registryArtifactDownloadApiPath(release.packageId, release.version), origin).toString(),
        catch: (cause) => new WorkshopPrivateArtifactReadError('verification-failed', 'verification', { cause }),
      });
      // Transfer detaches the entire backing buffer. Isolate borrowed subviews before hashing.
      const releaseDocumentBytes = viewsWholeBuffer(document) ? document : Uint8Array.from(document);
      const capabilityBytes = yield* exchange((active) => verifyDigest(releaseDocumentBytes, release.releaseDocumentSha256).pipe(
        Effect.andThen(fetchBytes(active, 'capability', (signal) => options.fetchCapability(canonicalUrl, {
          method: 'GET',
          credentials: 'include',
          redirect: 'error',
          referrerPolicy: 'no-referrer',
          cache: 'no-store',
          signal,
          headers: { Accept: 'application/json' },
        }), CAPABILITY_RESPONSE_MAX_BYTES, now)),
      ));
      const capability = yield* Effect.try({
        try: () => {
          const payload: unknown = JSON.parse(utf8Decoder.decode(capabilityBytes));
          return artifactDownloadCapabilityResponseCodec.decode(payload).data;
        },
        catch: (cause) => new WorkshopPrivateArtifactReadError('verification-failed', 'capability', {
          cause, status: 200, detail: 'response-decode',
        }),
      });
      if (!capabilityMatchesRelease(release, capability)) {
        return yield* Effect.fail(new WorkshopPrivateArtifactReadError('verification-failed', 'capability', { detail: 'release-mismatch' }));
      }

      // A new signed GET always starts at byte zero. The URL must still be
      // valid when it starts, even if the previous response outlived it.
      const validUntil = Date.parse(capability.download.validUntil);
      const artifactBytes = yield* exchange((active) => Effect.gen(function* () {
        if (validUntil <= now()) {
          return yield* Effect.fail(new WorkshopPrivateArtifactReadError('download-expired', 'capability'));
        }
        return yield* fetchBytes(active, 'artifact', (signal) => requestFetch(
          new Request(capability.download.url, {
            method: 'GET',
            credentials: 'omit',
            redirect: 'error',
            referrerPolicy: 'no-referrer',
            cache: 'no-store',
            signal,
            headers: { Accept: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE },
          }),
        ), release.artifact.byteLength, now);
      })).pipe(Effect.retry({
        times: 2,
        schedule: artifactBackoff,
        while: (failure) => failure.reason === 'temporarily-unavailable'
          && (failure.detail !== 'http' || isTransientHttpStatus(failure.status))
          && !failure.retryAfterMilliseconds,
      }));
      yield* exchange(() => verifyDigest(artifactBytes, release.artifact.sha256));
      return { release, releaseDocumentBytes, artifactBytes };
    });
    return yield* untilAborted(transfer, input.signal, (signal) => {
      interrupted = new WorkshopPrivateArtifactReadError('temporarily-unavailable', 'transport', {
        cause: signal.reason, detail: 'cancelled',
      });
      return interrupted;
    }).pipe(Effect.tapError((failure) => Effect.sync(() => {
      const readError = failure instanceof WorkshopPrivateArtifactReadError ? failure : undefined;
      if (readError) {
        readError.diagnostic = {
          ...readError.diagnostic,
          packageId: release.packageId,
          version: release.version,
          artifactBytes: release.artifact.byteLength,
          releaseDocumentBytes: document.byteLength,
        };
        if (!isReportableWorkshopPrivateArtifactFailure(readError)) return;
      }
      if (input.signal?.aborted) return;
      const failureId = reportWorkshopClientFailure(failure, {
        subsystem: 'session', operation: 'download_artifact',
        ...(readError ? {
          errorProjection: projectWorkshopPrivateArtifactFailure(readError),
          ...(readError.failureId ? { failureId: readError.failureId } : {}),
        } : {}),
      });
      if (readError) readError.failureId ??= failureId;
    })));
  });

  return Object.freeze({
    download(input) { return runPromise(download(input), { runner }); },
  });
}
