import { createHash } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import {
  WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS,
  WorkshopImageError,
  type NormalizedPrivateImageMetadataV1,
  type WorkshopSourceImageMediaType,
} from '@daoyuan/domain/assets';
import {
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
} from '@daoyuan/domain/normalized-image';
import { makeTestRunner } from '@daoyuan/effect-kit/testing';
import type { EffectRunner } from '@daoyuan/effect-kit/run';
import { isExpectedRejection } from '@daoyuan/monitoring/expected-rejection';
import { readRuntimeFailureFacts } from '@daoyuan/monitoring/failure-phase';

import { WorkshopAssetDeadlineExceeded } from './deadline';
import { WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION } from '@daoyuan/domain/dymod/contracts';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type {
  WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import type {
  WorkshopReadOnlyRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/read-only-identity';
import {
  buildPrivateImageBlobPathname,
  type ServerOwnedBlobPathname,
  type WorkshopBlobReadStorePort,
  type WorkshopBlobStorePort,
} from '@daoyuan/blob/workshop';

import {
  createWorkshopImageAssetMaintenanceOperations,
} from './maintenance-operations';
import { failure, rejection } from './drizzle-persistence-primitives';
import {
  createWorkshopImageNormalizationOperations,
  type WorkshopImageNormalizer,
  type WorkshopImageSourceOpener,
} from './normalization-operations';
import type {
  DraftAssetPreviewDescriptor,
  ExpireUploadRecord,
  NormalizeImageAdmission,
  NormalizeImageClaim,
  PersistedPrivateImageObject,
  PrivateImagePreviewDescriptor,
  WorkshopImageMaintenancePersistence,
  WorkshopImageNormalizationPersistence,
  WorkshopImagePersistenceResult,
  WorkshopImagePreviewPersistence,
} from './persistence';
import { createWorkshopImagePreviewOperations } from './preview-operations';

const actor: WorkshopActor = {
  profileId: '019b1022-8a8e-7a86-96e8-3d458ac37203',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const transaction = Object.freeze({ kind: 'asset-operation-test' });
const claim: NormalizeImageClaim = Object.freeze({
  kind: 'claimed',
  uploadIntentId: '019b1022-8a8e-7a86-96e8-3d458ac37201',
  ownerProfileId: actor.profileId,
  packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac37204',
  draftId: '019b1022-8a8e-7a86-96e8-3d458ac37205',
  privateObjectId: '019b1022-8a8e-7a86-96e8-3d458ac37206',
  environment: 'preview',
  declaredByteLength: 1,
  declaredMediaType: 'image/png',
  uploadDeadlineAt: new Date('2030-01-01T00:00:00.000Z'),
});
const admission: NormalizeImageAdmission = Object.freeze({
  uploadIntentId: claim.uploadIntentId,
  declaredByteLength: claim.declaredByteLength,
  declaredMediaType: claim.declaredMediaType,
  uploadDeadlineAt: claim.uploadDeadlineAt,
});
const request = new Request('https://workshop.example/workshop/api/assets/normalize', {
  method: 'POST',
});
const normalizeCommand = Object.freeze({
  schemaVersion: 1 as const,
  data: { uploadIntentId: claim.uploadIntentId },
});
const normalizedBytes = Buffer.from([2]);
const normalizedSha256 = createHash('sha256').update(normalizedBytes).digest('hex');
const normalizedMetadata: NormalizedPrivateImageMetadataV1 = Object.freeze({
  normalizerVersion: WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION,
  blobId: `sha256:${normalizedSha256}`,
  sha256: normalizedSha256,
  mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
  width: 1,
  height: 1,
  byteLength: normalizedBytes.byteLength,
  blurDataURL: 'data:image/webp;base64,AAAA',
});
const canonicalPathname = buildPrivateImageBlobPathname({
  packageRecordId: claim.packageRecordId,
  draftId: claim.draftId,
  privateObjectId: claim.privateObjectId,
  sha256: normalizedSha256,
});
const plannedObject: PersistedPrivateImageObject = Object.freeze({
  privateObjectId: claim.privateObjectId,
  sourceUploadIntentId: claim.uploadIntentId,
  ownerProfileId: claim.ownerProfileId,
  packageRecordId: claim.packageRecordId,
  environment: claim.environment,
  state: 'planned',
  pathname: canonicalPathname,
  blobUrl: null,
  etag: null,
  metadata: normalizedMetadata,
  referenceCount: 0,
  quotaReleasedAt: null,
});

const startedAt = new Date('2029-01-01T00:00:00.000Z');
const generatedId = '019b1022-8a8e-7a86-96e8-3d458ac37209';

function mutationIdentity(): WorkshopRequestIdentity<typeof transaction> {
  return {
    readActor: async () => actor,
    async withMutationActor(_request, mutation) {
      const decision = await mutation(actor, transaction);
      if (decision.status === 'rollback') throw decision.error;
      return {
        actor,
        created: false,
        lookupKeyRotated: false,
        result: decision.value,
      };
    },
    async withExistingActor() {
      throw new Error('Unexpected existing actor path');
    },
  };
}

function readIdentity(): WorkshopReadOnlyRequestIdentity<typeof transaction> {
  return {
    readActor: async () => actor,
    async withReadOnlyActor(_request, callback) {
      return { actor, result: await callback(actor, transaction, new AbortController().signal) };
    },
  };
}

type BlobRequest = Readonly<{
  method: 'get' | 'head' | 'put' | 'delete';
  pathname: string;
  options?: unknown;
}>;
type PrivatePutInput = Parameters<WorkshopBlobStorePort<'private'>['put']>[0];
type PrivatePutResult = Awaited<ReturnType<WorkshopBlobStorePort<'private'>['put']>>;
/** Replaces the provider's PUT; `write` stores the body the way the provider would. */
type PutBehaviour = (
  input: PrivatePutInput,
  write: () => Promise<PrivatePutResult>,
) => Promise<PrivatePutResult>;

/** In-memory object store with the provider's request log. */
function memoryBlobStore(behaviour: Readonly<{
  put?: PutBehaviour;
  headFailure?: unknown;
  /** HEAD answers only by failing with its signal's reason. */
  stallHead?: true;
}> = {}) {
  const objects = new Map<string, Readonly<{
    bytes: Uint8Array;
    contentType: string;
    etag: string;
  }>>();
  const requests: BlobRequest[] = [];

  function read(pathname: string) {
    const object = objects.get(pathname);
    if (!object) return null;
    const metadata = {
      pathname,
      url: `https://blob.example/${pathname}`,
      contentType: object.contentType,
      contentDisposition: 'inline',
      cacheControl: 'private, no-store',
      etag: object.etag,
      size: object.bytes.byteLength,
      uploadedAt: new Date(0),
    };
    return {
      metadata,
      stream: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(object.bytes);
          controller.close();
        },
      }),
    };
  }

  async function write(input: PrivatePutInput): Promise<PrivatePutResult> {
    const bytes = Buffer.isBuffer(input.body)
      ? Uint8Array.from(input.body)
      : new Uint8Array(await new Blob([input.body]).arrayBuffer());
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const etag = `etag-${sha256.slice(0, 8)}`;
    objects.set(input.pathname, { bytes, contentType: input.contentType, etag });
    return {
      pathname: input.pathname,
      url: `https://blob.example/${input.pathname}`,
      contentType: input.contentType,
      contentDisposition: 'inline',
      etag,
      verifiedSha256: sha256,
    };
  }

  const privateStore: WorkshopBlobStorePort<'private'> = {
    access: 'private',
    async get(pathname, options) {
      requests.push({ method: 'get', pathname, options });
      return read(pathname);
    },
    async head(pathname, options) {
      requests.push({ method: 'head', pathname, options });
      if (behaviour.headFailure !== undefined) throw behaviour.headFailure;
      const signal = options?.signal;
      if (behaviour.stallHead && signal) {
        return new Promise<never>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        });
      }
      return read(pathname)?.metadata ?? null;
    },
    async put(input) {
      requests.push({ method: 'put', pathname: input.pathname, options: input });
      return behaviour.put ? behaviour.put(input, () => write(input)) : write(input);
    },
    async delete(pathname, options) {
      requests.push({ method: 'delete', pathname, options });
      objects.delete(pathname);
    },
  };
  const publicStore: WorkshopBlobReadStorePort<'public'> = {
    access: 'public',
    async get(pathname, options) {
      requests.push({ method: 'get', pathname, options });
      const object = read(pathname);
      return object && {
        ...object,
        metadata: { ...object.metadata, downloadUrl: object.metadata.url },
      };
    },
  };

  return {
    privateStore,
    publicStore,
    seed(pathname: string, bytes: Uint8Array, contentType: string, etag: string) {
      objects.set(pathname, { bytes, contentType, etag });
    },
    has: (pathname: string) => objects.has(pathname),
    bytes: (pathname: string) => objects.get(pathname)?.bytes,
    methods: () => requests.map(entry => entry.method),
    requests: () => [...requests],
  };
}

type NormalizationPersistence = WorkshopImageNormalizationPersistence<typeof transaction>;
type NormalizationWrite = keyof NormalizationPersistence;
type IntentState =
  | 'reserved'
  | 'authorized'
  | 'rejected'
  | 'claimed'
  | 'planned'
  | 'ready'
  | 'failed';

/**
 * In-memory upload intent with the lifecycle the database enforces. A write
 * from the wrong state is a state conflict; `respond` replaces the database's
 * answer for one write (a returned rejection, or a thrown failure). `claim` is
 * what the database returns when the claim commits, which may carry a later
 * deadline than the admission did.
 */
function memoryUploadIntent(options: Readonly<{
  claim?: NormalizeImageClaim;
  gcOutboxId?: string;
  respond?: Partial<NormalizationPersistence>;
}> = {}) {
  const intentClaim = options.claim ?? claim;
  const gcOutboxId = options.gcOutboxId ?? null;
  let state: IntentState = 'reserved';
  const writes: Array<Readonly<{ write: NormalizationWrite; record: unknown }>> = [];

  async function settle<Value>(
    write: NormalizationWrite,
    record: unknown,
    from: readonly IntentState[],
    to: IntentState,
    respond: (() => Promise<WorkshopImagePersistenceResult<Value>>) | undefined,
    value: () => Value,
  ): Promise<WorkshopImagePersistenceResult<Value>> {
    writes.push({ write, record });
    const result: WorkshopImagePersistenceResult<Value> = respond
      ? await respond()
      : from.includes(state)
        ? { ok: true, value: value() }
        : { ok: false, code: 'UPLOAD_INTENT_STATE_CONFLICT' };
    if (result.ok) state = to;
    return result;
  }

  const respond = options.respond ?? {};
  const persistence: NormalizationPersistence = {
    authorizeNormalization: (tx, record) => settle(
      'authorizeNormalization', record, ['reserved'], 'authorized',
      respond.authorizeNormalization && (() => respond.authorizeNormalization!(tx, record)),
      () => admission,
    ),
    rejectNormalization: (tx, record) => settle(
      'rejectNormalization', record, ['authorized'], 'rejected',
      respond.rejectNormalization && (() => respond.rejectNormalization!(tx, record)),
      () => ({ gcOutboxId }),
    ),
    claimNormalization: (tx, record) => settle(
      'claimNormalization', record, ['authorized'], 'claimed',
      respond.claimNormalization && (() => respond.claimNormalization!(tx, record)),
      () => intentClaim,
    ),
    planNormalizedImage: (tx, record) => settle(
      'planNormalizedImage', record, ['claimed'], 'planned',
      respond.planNormalizedImage && (() => respond.planNormalizedImage!(tx, record)),
      () => ({ ...plannedObject, pathname: record.pathname, metadata: record.metadata }),
    ),
    finalizeNormalization: (tx, record) => settle(
      'finalizeNormalization', record, ['planned'], 'ready',
      respond.finalizeNormalization && (() => respond.finalizeNormalization!(tx, record)),
      () => ({ metadata: record.metadata }),
    ),
    failNormalization: (tx, record) => settle(
      'failNormalization', record, ['claimed', 'planned'], 'failed',
      respond.failNormalization && (() => respond.failNormalization!(tx, record)),
      () => ({ gcOutboxId }),
    ),
  };

  return {
    persistence,
    state: () => state,
    writes: () => writes.map(entry => entry.write),
    record: (write: NormalizationWrite) => [...writes].reverse().find(entry => entry.write === write)?.record,
  };
}

const normalizeToFixture: WorkshopImageNormalizer = async () => ({
  bytes: normalizedBytes,
  metadata: normalizedMetadata,
});

type NormalizationStageRunner = NonNullable<Parameters<
  typeof createWorkshopImageNormalizationOperations<typeof transaction>
>[0]['runStage']>;

function normalizationHarness(options: Readonly<{
  intent?: Parameters<typeof memoryUploadIntent>[0];
  put?: PutBehaviour;
  normalizeImage?: WorkshopImageNormalizer;
  now?: () => Date;
  runStage?: NormalizationStageRunner;
  runner?: EffectRunner;
}> = {}) {
  const stages: string[] = [];
  const deferred: string[] = [];
  const superseded: Array<Readonly<{ primary: unknown; stage: string; request: Request }>> = [];
  const intent = memoryUploadIntent(options.intent);
  const blobs = memoryBlobStore({ put: options.put });
  const operations = createWorkshopImageNormalizationOperations({
    persistence: intent.persistence,
    requestIdentity: mutationIdentity(),
    blobPlatform: { environment: 'preview', privateStore: blobs.privateStore },
    runTransaction: operation => operation(transaction),
    normalizeImage: options.normalizeImage ?? normalizeToFixture,
    generateId: () => generatedId,
    now: options.now ?? (() => startedAt),
    deferCleanupOutbox: outboxId => deferred.push(outboxId),
    runStage: options.runStage ?? ((stage, operation) => {
      stages.push(stage);
      return operation();
    }),
    reportSupersededFailure: (primary, stage, request) => {
      superseded.push({ primary, stage, request });
    },
    ...(options.runner === undefined ? {} : { runner: options.runner }),
  });
  return { operations, intent, blobs, stages, deferred, superseded };
}

/** A caller's source body that records whether it was opened and read. */
function trackedSource(
  bytes: Uint8Array,
  mediaType: WorkshopSourceImageMediaType = 'image/png',
  read: (signal: AbortSignal) => Promise<Uint8Array> = async () => bytes,
) {
  const source = { opened: false, read: false };
  const open: WorkshopImageSourceOpener = () => {
    source.opened = true;
    return {
      byteLength: bytes.byteLength,
      mediaType,
      readBytes: (signal) => {
        source.read = true;
        return read(signal);
      },
    };
  };
  return { open, source };
}

function sourceOf(
  bytes: Uint8Array,
  mediaType: WorkshopSourceImageMediaType = 'image/png',
): WorkshopImageSourceOpener {
  return trackedSource(bytes, mediaType).open;
}

describe('Workshop image normalization diagnostics', () => {
  it('names each lifecycle stage of a successful normalization in order', async () => {
    const harness = normalizationHarness();

    await harness.operations.normalizeUpload(request, normalizeCommand, sourceOf(Uint8Array.of(1)));

    expect(harness.stages).toEqual([
      'image_admission',
      'image_source_read',
      'image_claim',
      'image_normalize',
      'image_canonical_plan',
      'image_canonical_write',
      'image_finalize',
    ]);
  });

  it('attributes a returned persistence rejection to its lifecycle stage', async () => {
    const failingStages: string[] = [];
    const harness = normalizationHarness({
      intent: {
        respond: {
          finalizeNormalization: async () => ({ ok: false, code: 'UPLOAD_INTENT_STATE_CONFLICT' }),
        },
      },
      runStage: async (stage, operation) => {
        try {
          return await operation();
        } catch (error) {
          failingStages.push(stage);
          throw error;
        }
      },
    });

    await expect(harness.operations.normalizeUpload(
      request, normalizeCommand, sourceOf(Uint8Array.of(1)),
    )).rejects.toMatchObject({ code: 'UPLOAD_INTENT_STATE_CONFLICT' });
    expect(failingStages[0]).toBe('image_finalize');
  });

  it('keeps a normalization failure when recording that failure also fails', async () => {
    const settlementError = new Error('database unavailable while recording failure');
    const providerError = new Error('provider transform failed');
    const harness = normalizationHarness({
      normalizeImage: async () => { throw providerError; },
      intent: { respond: { failNormalization: async () => { throw settlementError; } } },
    });

    await expect(harness.operations.normalizeUpload(
      request, normalizeCommand, sourceOf(Uint8Array.of(1)),
    )).rejects.toBe(settlementError);

    expect(harness.superseded).toEqual([{
      primary: expect.objectContaining({ code: 'NORMALIZATION_FAILED', cause: providerError }),
      stage: 'image_failure_settlement',
      request,
    }]);
    expect(harness.stages.slice(-1)).toEqual(['image_failure_settlement']);
  });

  it('keeps a rejected source when terminalizing its intent fails', async () => {
    const settlementError = new Error('database unavailable while rejecting intent');
    const harness = normalizationHarness({
      intent: { respond: { rejectNormalization: async () => { throw settlementError; } } },
    });

    await expect(harness.operations.normalizeUpload(
      request, normalizeCommand, sourceOf(Uint8Array.of(1), 'image/jpeg'),
    )).rejects.toBe(settlementError);

    expect(harness.superseded).toEqual([{
      primary: expect.objectContaining({ code: 'SOURCE_MEDIA_TYPE_MISMATCH' }),
      stage: 'image_intent_rejection',
      request,
    }]);
    expect(harness.intent.writes()).not.toContain('claimNormalization');
  });

  it('reports a mismatched intent during cleanup and preserves the source error', async () => {
    const cleanupFailures: unknown[] = [];
    const harness = normalizationHarness({
      intent: { respond: { rejectNormalization: async () => ({ ok: false, code: 'DRAFT_NOT_EDITABLE' }) } },
      runStage: async (stage, operation) => {
        try {
          return await operation();
        } catch (error) {
          if (stage === 'image_intent_rejection') cleanupFailures.push(error);
          throw error;
        }
      },
    });

    await expect(harness.operations.normalizeUpload(
      request, normalizeCommand, sourceOf(Uint8Array.of(1), 'image/jpeg'),
    )).rejects.toMatchObject({ code: 'SOURCE_MEDIA_TYPE_MISMATCH' });
    expect(cleanupFailures).toMatchObject([{ code: 'DRAFT_NOT_EDITABLE' }]);
  });

  it('does not report a superseded failure when settlement succeeds', async () => {
    const harness = normalizationHarness({
      normalizeImage: async () => { throw new Error('provider transform failed'); },
    });

    await expect(harness.operations.normalizeUpload(
      request, normalizeCommand, sourceOf(Uint8Array.of(1)),
    )).rejects.toMatchObject({ code: 'NORMALIZATION_FAILED' });
    expect(harness.intent.state()).toBe('failed');
    expect(harness.superseded).toEqual([]);
  });
});

describe('Workshop image normalization admission', () => {
  it('authorizes the current reserved intent before opening its source', async () => {
    const harness = normalizationHarness();
    let stateWhenOpened: IntentState | undefined;
    const openSource: WorkshopImageSourceOpener = () => {
      stateWhenOpened = harness.intent.state();
      return sourceOf(Uint8Array.of(1))();
    };

    await expect(harness.operations.normalizeUpload(request, normalizeCommand, openSource))
      .resolves.toMatchObject({ data: { status: 'ready' } });
    expect(stateWhenOpened).toBe('authorized');
    expect(harness.intent.record('authorizeNormalization')).toEqual({
      actor,
      environment: 'preview',
      uploadIntentId: claim.uploadIntentId,
      authorizedAt: startedAt,
    });
    expect(harness.intent.state()).toBe('ready');
  });

  it.each([
    { result: failure('UPLOAD_INTENT_NOT_FOUND'), expected: false },
    { result: rejection('UPLOAD_INTENT_NOT_FOUND'), expected: true },
    { result: failure('UPLOAD_INTENT_EXPIRED'), expected: false },
    { result: rejection('UPLOAD_INTENT_EXPIRED'), expected: true },
  ])('preserves $result.code (expected=$expected) without opening the source', async ({ result, expected }) => {
    const harness = normalizationHarness({
      intent: { respond: { authorizeNormalization: async () => result } },
    });
    const { open, source } = trackedSource(Uint8Array.of(1));

    const error: unknown = await harness.operations.normalizeUpload(request, normalizeCommand, open).catch(cause => cause);
    expect(error).toMatchObject({ code: result.code });
    expect(isExpectedRejection(error)).toBe(expected);
    expect(source.opened).toBe(false);
    expect(harness.intent.writes()).toEqual(['authorizeNormalization']);
  });

  it.each([
    ['length', Uint8Array.of(1, 2), 'image/png', 'UPLOAD_DECLARED_SIZE_MISMATCH'],
    ['media type', Uint8Array.of(1), 'image/jpeg', 'SOURCE_MEDIA_TYPE_MISMATCH'],
  ] as const)('rejects a declared %s mismatch before reading or claiming', async (
    _label,
    bytes,
    mediaType,
    code,
  ) => {
    const harness = normalizationHarness();
    const { open, source } = trackedSource(bytes, mediaType);

    await expect(harness.operations.normalizeUpload(request, normalizeCommand, open))
      .rejects.toMatchObject({ code });
    expect(source.read).toBe(false);
    expect(harness.intent.state()).toBe('rejected');
    expect(harness.intent.writes()).not.toContain('claimNormalization');
  });

  it('rejects an elapsed upload deadline without reading the source', async () => {
    const harness = normalizationHarness({ now: () => admission.uploadDeadlineAt });
    const { open, source } = trackedSource(Uint8Array.of(1));

    const error: unknown = await harness.operations.normalizeUpload(request, normalizeCommand, open).catch(cause => cause);
    expect(error).toMatchObject({ code: 'UPLOAD_INTENT_EXPIRED' });
    expect(isExpectedRejection(error)).toBe(true);
    expect(source.read).toBe(false);
    expect(harness.intent.state()).toBe('rejected');
  });

  it('stops reading the source when the caller disconnects', async () => {
    const abort = new AbortController();
    const disconnect = new DOMException('caller disconnected', 'AbortError');
    const harness = normalizationHarness();
    let readSignal: AbortSignal | undefined;
    const { open } = trackedSource(Uint8Array.of(1), 'image/png', async (signal) => {
      readSignal = signal;
      abort.abort(disconnect);
      throw signal.reason;
    });

    await expect(harness.operations.normalizeUpload(
      new Request(request, { signal: abort.signal }),
      normalizeCommand,
      open,
    )).rejects.toBe(disconnect);
    expect(readSignal?.reason).toBe(disconnect);
    expect(harness.intent.state()).toBe('rejected');
  });

  it.each([
    ['the remaining upload deadline', 5_000, 5_000],
    [
      'one upload window when the stored deadline is further away',
      365 * 24 * 60 * 60 * 1_000,
      WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS,
    ],
  ])('expires a source read after %s', async (_label, remainingMs, expiresAfterMs) => {
    const test = makeTestRunner();
    try {
      const harness = normalizationHarness({
        now: () => new Date(admission.uploadDeadlineAt.getTime() - remainingMs),
        runner: test.runner,
      });
      let readSignal: AbortSignal | undefined;
      const { open } = trackedSource(Uint8Array.of(1), 'image/png', signal => (
        new Promise<Uint8Array>((_resolve, reject) => {
          readSignal = signal;
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        })
      ));
      const outcome = harness.operations.normalizeUpload(request, normalizeCommand, open).then(
        value => ({ status: 'fulfilled' as const, value }),
        error => ({ status: 'rejected' as const, error }),
      );

      expect(await test.nextWakeUp()).toBe(expiresAfterMs);
      await test.advance(expiresAfterMs - 1);
      expect(readSignal?.aborted).toBe(false);
      await test.advance(1);

      await expect(outcome).resolves.toMatchObject({
        status: 'rejected',
        error: { code: 'UPLOAD_INTENT_EXPIRED' },
      });
      expect(readSignal?.aborted).toBe(true);
      expect(harness.intent.state()).toBe('rejected');
    } finally {
      await test.dispose();
    }
  });

  it('fails the claimed normalization when storing outlasts the upload window', async () => {
    const test = makeTestRunner();
    try {
      let putSignal: AbortSignal | undefined;
      const harness = normalizationHarness({
        runner: test.runner,
        put: input => new Promise((_resolve, reject) => {
          putSignal = input.signal;
          input.signal?.addEventListener('abort', () => reject(input.signal?.reason), { once: true });
        }),
      });
      const outcome = harness.operations.normalizeUpload(request, normalizeCommand, sourceOf(Uint8Array.of(1))).then(
        value => ({ status: 'fulfilled' as const, value }),
        error => ({ status: 'rejected' as const, error: error as unknown }),
      );

      expect(await test.nextWakeUp()).toBe(WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS);
      await test.advance(WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS);

      const settled = await outcome;
      expect(settled).toMatchObject({ status: 'rejected', error: { code: 'NORMALIZATION_FAILED' } });
      const cause = settled.status === 'rejected' ? (settled.error as Error).cause : undefined;
      expect(cause).toBeInstanceOf(WorkshopAssetDeadlineExceeded);
      expect(readRuntimeFailureFacts(cause).errorType).toBe('TimeoutError');
      expect(putSignal?.aborted).toBe(true);
      expect(harness.intent.state()).toBe('failed');
    } finally {
      await test.dispose();
    }
  });

  it('records the failure and its GC handoff only after a plan that outlasts the deadline settles', async () => {
    const test = makeTestRunner();
    try {
      const gcOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac37211';
      let finishPlan!: () => void;
      const planSettled = new Promise<void>((resolve) => { finishPlan = resolve; });
      const harness = normalizationHarness({
        runner: test.runner,
        intent: {
          gcOutboxId,
          respond: {
            // The plan transaction takes no signal: it commits after the deadline.
            planNormalizedImage: async (_transaction, record) => {
              await planSettled;
              return { ok: true, value: { ...plannedObject, pathname: record.pathname, metadata: record.metadata } };
            },
          },
        },
      });
      const outcome = harness.operations.normalizeUpload(request, normalizeCommand, sourceOf(Uint8Array.of(1))).then(
        value => ({ status: 'fulfilled' as const, value }),
        error => ({ status: 'rejected' as const, error: error as unknown }),
      );

      await test.advance(await test.nextWakeUp());
      expect(harness.intent.writes()).not.toContain('failNormalization');
      finishPlan();

      await expect(outcome).resolves.toMatchObject({ status: 'rejected', error: { code: 'NORMALIZATION_FAILED' } });
      expect(harness.intent.writes().slice(-2)).toEqual(['planNormalizedImage', 'failNormalization']);
      expect(harness.intent.state()).toBe('failed');
      expect(harness.intent.record('failNormalization')).toMatchObject({ failureCode: 'NORMALIZATION_FAILED' });
      expect(harness.deferred).toEqual([gcOutboxId]);
    } finally {
      await test.dispose();
    }
  });

  it('hands a canonical object that lands after the deadline to GC with the failure', async () => {
    const test = makeTestRunner();
    try {
      const gcOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac37212';
      let releasePut!: () => void;
      const putReleased = new Promise<void>((resolve) => { releasePut = resolve; });
      const harness = normalizationHarness({
        runner: test.runner,
        intent: { gcOutboxId },
        // The provider write ignores the signal and completes late.
        put: async (_input, write) => {
          await putReleased;
          return write();
        },
      });
      const outcome = harness.operations.normalizeUpload(request, normalizeCommand, sourceOf(Uint8Array.of(1))).then(
        value => ({ status: 'fulfilled' as const, value }),
        error => ({ status: 'rejected' as const, error: error as unknown }),
      );

      await test.advance(await test.nextWakeUp());
      expect(harness.intent.writes()).not.toContain('failNormalization');
      releasePut();

      await expect(outcome).resolves.toMatchObject({ status: 'rejected', error: { code: 'NORMALIZATION_FAILED' } });
      expect(harness.blobs.has(canonicalPathname)).toBe(true);
      expect(harness.intent.writes().slice(-2)).toEqual(['planNormalizedImage', 'failNormalization']);
      expect(harness.intent.state()).toBe('failed');
      expect(harness.deferred).toEqual([gcOutboxId]);
    } finally {
      await test.dispose();
    }
  });

  it('durably rejects an unacceptable source and defers only committed GC work', async () => {
    const gcOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac37210';
    const framingFailure = new Error('transport framing rejected');
    const harness = normalizationHarness({ intent: { gcOutboxId } });

    await expect(harness.operations.normalizeUpload(request, normalizeCommand, () => {
      throw framingFailure;
    })).rejects.toBe(framingFailure);
    expect(harness.intent.state()).toBe('rejected');
    expect(harness.intent.record('rejectNormalization')).toEqual({
      actor,
      environment: 'preview',
      uploadIntentId: claim.uploadIntentId,
      rejectedAt: startedAt,
      gcOutboxId: generatedId,
    });
    expect(harness.deferred).toEqual([gcOutboxId]);
  });

  it.each([
    failure('UPLOAD_INTENT_STATE_CONFLICT'),
    rejection('UPLOAD_INTENT_NOT_FOUND'),
  ])('keeps the source failure when cleanup returns $code after concurrent settlement', async result => {
    const harness = normalizationHarness({
      intent: {
        respond: {
          rejectNormalization: async () => result,
        },
      },
    });

    await expect(harness.operations.normalizeUpload(
      request,
      normalizeCommand,
      sourceOf(Uint8Array.of(1), 'image/webp'),
    )).rejects.toMatchObject({ code: 'SOURCE_MEDIA_TYPE_MISMATCH' });
  });
});

describe('Workshop image normalization ownership', () => {
  it('terminalizes the reserved intent when normalization capacity rejects the claim', async () => {
    const harness = normalizationHarness({
      intent: {
        respond: {
          claimNormalization: async () => ({ ok: false, code: 'NORMALIZATION_CAPACITY_EXCEEDED' }),
        },
      },
    });

    await expect(harness.operations.normalizeUpload(
      request, normalizeCommand, sourceOf(Uint8Array.of(1)),
    )).rejects.toMatchObject({ code: 'NORMALIZATION_CAPACITY_EXCEEDED' });
    expect(harness.intent.state()).toBe('rejected');
    expect(harness.intent.writes()).not.toContain('failNormalization');
    expect(harness.blobs.methods()).toEqual([]);
  });

  it('stores the normalized bytes and finalizes without a provider readback', async () => {
    const normalizerInputs: unknown[] = [];
    const harness = normalizationHarness({
      normalizeImage: async (input, options) => {
        normalizerInputs.push({ input, options });
        return normalizeToFixture(input, options);
      },
    });

    await expect(harness.operations.normalizeUpload(
      request, normalizeCommand, sourceOf(Uint8Array.of(1)),
    )).resolves.toMatchObject({ data: { status: 'ready', mimeType: 'image/webp' } });
    expect(normalizerInputs).toEqual([{
      input: { bytes: Uint8Array.of(1), declaredMediaType: 'image/png' },
      options: expect.objectContaining({
        signal: expect.any(AbortSignal),
        timeoutMs: expect.any(Number),
      }),
    }]);
    expect(harness.intent.record('claimNormalization')).toEqual({
      actor,
      environment: 'preview',
      uploadIntentId: claim.uploadIntentId,
      claimedAt: startedAt,
      receivedByteLength: 1,
      receivedMediaType: 'image/png',
    });
    expect(harness.blobs.bytes(canonicalPathname)).toEqual(Uint8Array.from(normalizedBytes));
    expect(harness.blobs.methods()).toEqual(['put']);
    expect(harness.intent.state()).toBe('ready');
  });

  it('finalizes a canonical write when the provider does not offer SHA attestation', async () => {
    const harness = normalizationHarness({
      put: async (_input, write) => {
        const { verifiedSha256: _attestation, ...written } = await write();
        return written;
      },
    });

    await expect(harness.operations.normalizeUpload(
      request, normalizeCommand, sourceOf(Uint8Array.of(1)),
    )).resolves.toMatchObject({ data: { status: 'ready' } });
    expect(harness.intent.state()).toBe('ready');
  });

  it('passes one absolute signal to PUT and does not finalize after it aborts', async () => {
    const abort = new AbortController();
    let normalizerSignal: AbortSignal | undefined;
    let putSignal: AbortSignal | undefined;
    const harness = normalizationHarness({
      normalizeImage: async (input, options) => {
        normalizerSignal = options?.signal;
        return normalizeToFixture(input, options);
      },
      put: async (input, write) => {
        putSignal = input.signal;
        const written = await write();
        abort.abort(new DOMException('caller disconnected', 'AbortError'));
        return written;
      },
    });

    await expect(harness.operations.normalizeUpload(
      new Request(request, { signal: abort.signal }),
      normalizeCommand,
      sourceOf(Uint8Array.of(1)),
    )).rejects.toMatchObject({ code: 'NORMALIZATION_FAILED' });
    expect(putSignal).toBe(normalizerSignal);
    expect(putSignal?.aborted).toBe(true);
    expect(harness.intent.state()).toBe('failed');
  });

  it('settles a cancelled provider write as failure even after the upload deadline', async () => {
    const uploadDeadlineAt = new Date(startedAt.getTime() + 3 * 60 * 1_000);
    const clock = { value: startedAt };
    const abort = new AbortController();
    let settleProvider!: () => void;
    let putStarted = false;
    const lateClaim = Object.freeze({ ...claim, uploadDeadlineAt });
    const harness = normalizationHarness({
      intent: { claim: lateClaim },
      put: async (_input, write) => {
        putStarted = true;
        await new Promise<void>((resolve) => { settleProvider = resolve; });
        return write();
      },
      now: () => new Date(clock.value),
    });
    const outcome = harness.operations.normalizeUpload(
      new Request(request, { signal: abort.signal }),
      normalizeCommand,
      sourceOf(Uint8Array.of(1)),
    ).then(
      value => ({ status: 'fulfilled' as const, value }),
      error => ({ status: 'rejected' as const, error }),
    );
    await vi.waitFor(() => expect(putStarted).toBe(true));

    abort.abort(new DOMException('caller disconnected', 'AbortError'));
    await Promise.resolve();
    expect(harness.intent.state()).toBe('planned');

    clock.value = new Date(uploadDeadlineAt.getTime() + 1);
    settleProvider();
    await expect(outcome).resolves.toMatchObject({
      status: 'rejected',
      error: { code: 'NORMALIZATION_FAILED' },
    });
    expect(harness.intent.state()).toBe('failed');
    expect(harness.intent.record('failNormalization')).toEqual({
      claim: lateClaim,
      failureCode: 'NORMALIZATION_FAILED',
      failedAt: clock.value,
      gcOutboxId: generatedId,
    });
  });

  it('records failure without a provider readback when the canonical PUT fails', async () => {
    const harness = normalizationHarness({
      put: async () => { throw new Error('provider rejected write'); },
    });

    await expect(harness.operations.normalizeUpload(
      request,
      normalizeCommand,
      sourceOf(Uint8Array.of(1)),
    )).rejects.toMatchObject({ code: 'NORMALIZATION_FAILED' });
    expect(harness.blobs.methods()).toEqual(['put']);
    expect(harness.intent.state()).toBe('failed');
  });

  it('preserves the provider failure when expiry has already settled the intent', async () => {
    const providerFailure = new WorkshopImageError(
      'NORMALIZATION_PROVIDER_UNAVAILABLE',
      'provider unavailable',
    );
    const harness = normalizationHarness({
      intent: {
        respond: {
          failNormalization: async () => ({ ok: false, code: 'UPLOAD_INTENT_STATE_CONFLICT' }),
        },
      },
      put: async () => { throw providerFailure; },
    });

    await expect(harness.operations.normalizeUpload(
      request, normalizeCommand, sourceOf(Uint8Array.of(1)),
    )).rejects.toBe(providerFailure);
    expect(harness.intent.writes()).toContain('failNormalization');
    expect(harness.intent.state()).toBe('planned');
  });

  it('rejects a provider write of the wrong media type without a provider readback', async () => {
    const harness = normalizationHarness({
      put: async (_input, write) => ({ ...await write(), contentType: 'image/png' }),
    });

    await expect(harness.operations.normalizeUpload(
      request, normalizeCommand, sourceOf(Uint8Array.of(1)),
    )).rejects.toMatchObject({ code: 'NORMALIZATION_FAILED' });
    expect(harness.blobs.methods()).toEqual(['put']);
    expect(harness.intent.state()).toBe('failed');
  });

  it('releases the claim without planning when its absolute upload deadline has elapsed',
    async () => {
      const expiredClaim = Object.freeze({
        ...claim,
        uploadDeadlineAt: new Date('2028-12-31T23:59:59.999Z'),
      });
      let normalized = false;
      const harness = normalizationHarness({
        intent: { claim: expiredClaim },
        normalizeImage: async (input, options) => {
          normalized = true;
          return normalizeToFixture(input, options);
        },
      });

      await expect(harness.operations.normalizeUpload(
        request, normalizeCommand, sourceOf(Uint8Array.of(1)),
      )).rejects.toMatchObject({ code: 'UPLOAD_INTENT_EXPIRED' });
      expect(normalized).toBe(false);
      expect(harness.intent.writes()).not.toContain('planNormalizedImage');
      expect(harness.blobs.methods()).toEqual([]);
      expect(harness.intent.state()).toBe('failed');
    });

  it('records deterministic failure and defers only its committed cleanup handoff', async () => {
    const gcOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac37210';
    const harness = normalizationHarness({
      intent: { gcOutboxId },
      normalizeImage: async () => {
        throw new WorkshopImageError('SOURCE_DECODE_FAILED', 'bad source');
      },
    });

    await expect(harness.operations.normalizeUpload(
      request, normalizeCommand, sourceOf(Uint8Array.of(1)),
    )).rejects.toMatchObject({ code: 'SOURCE_DECODE_FAILED' });
    expect(harness.intent.state()).toBe('failed');
    expect(harness.deferred).toEqual([gcOutboxId]);
    expect(harness.blobs.methods()).toEqual([]);
  });
});

function imageDescriptor(pathname: ServerOwnedBlobPathname, bytes: Uint8Array, etag: string) {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return {
    pathname,
    blobId: `sha256:${sha256}`,
    sha256,
    mimeType: 'image/webp' as const,
    width: 1,
    height: 1,
    byteLength: bytes.byteLength,
    etag,
  };
}

/** Preview reads over in-memory descriptors and two in-memory stores. */
function previewHarness(descriptors: Readonly<{
  privateImages?: Readonly<Record<string, PrivateImagePreviewDescriptor>>;
  draftAssets?: Readonly<Record<string, DraftAssetPreviewDescriptor>>;
}>) {
  const privateBlobs = memoryBlobStore();
  const publicBlobs = memoryBlobStore();
  const persistence: WorkshopImagePreviewPersistence<typeof transaction> = {
    async getPreviewDescriptor(_transaction, record) {
      const descriptor = descriptors.privateImages?.[record.privateObjectId];
      return descriptor
        ? { ok: true, value: descriptor }
        : { ok: false, code: 'PRIVATE_IMAGE_NOT_FOUND' };
    },
    async getDraftAssetPreviewDescriptor(_transaction, record) {
      const descriptor = descriptors.draftAssets?.[record.assetId];
      return descriptor
        ? { ok: true, value: descriptor }
        : { ok: false, code: 'ASSET_NOT_FOUND' };
    },
  };
  const operations = createWorkshopImagePreviewOperations({
    persistence,
    requestIdentity: readIdentity(),
    blobPlatform: {
      environment: 'preview',
      privateStore: privateBlobs.privateStore,
      publicStore: publicBlobs.publicStore,
    },
  });
  return { operations, privateBlobs, publicBlobs };
}

async function readAll(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

describe('Workshop image preview streaming', () => {
  const privatePathname = 'private/packages/p/drafts/d/image.webp' as ServerOwnedBlobPathname;
  const publicPathname = 'registry/releases/p/asset.webp' as ServerOwnedBlobPathname;
  const draftAssetId = `asset_${claim.privateObjectId}`;

  it('streams the verified private image', async () => {
    const bytes = Uint8Array.from([1, 2, 3]);
    const harness = previewHarness({
      privateImages: {
        [claim.privateObjectId]: {
          privateObjectId: claim.privateObjectId,
          ...imageDescriptor(privatePathname, bytes, 'etag'),
        },
      },
    });
    harness.privateBlobs.seed(privatePathname, bytes, 'image/webp', 'etag');

    const preview = await harness.operations.getPrivatePreview(request, {
      schemaVersion: 1,
      data: { privateObjectId: claim.privateObjectId },
    });
    await expect(readAll(preview.stream)).resolves.toEqual(bytes);
  });

  it('opens inherited Draft assets only from the public store', async () => {
    const bytes = Uint8Array.from([4, 5, 6]);
    const descriptor = imageDescriptor(publicPathname, bytes, 'public-etag');
    const harness = previewHarness({
      draftAssets: { [draftAssetId]: { store: 'public', ...descriptor } },
    });
    harness.publicBlobs.seed(publicPathname, bytes, 'image/webp', 'public-etag');
    harness.privateBlobs.seed(publicPathname, Uint8Array.from([9, 9, 9]), 'image/webp', 'public-etag');

    const preview = await harness.operations.getDraftAssetPreview(request, {
      schemaVersion: 1,
      data: { draftId: claim.draftId, assetId: draftAssetId, contentVersion: descriptor.sha256 },
    });
    await expect(readAll(preview.stream)).resolves.toEqual(bytes);
    expect(harness.privateBlobs.methods()).toEqual([]);
  });

  it('refuses a Draft asset preview for another content version without reading it', async () => {
    const bytes = Uint8Array.from([4, 5, 6]);
    const harness = previewHarness({
      draftAssets: {
        [draftAssetId]: { store: 'public', ...imageDescriptor(publicPathname, bytes, 'public-etag') },
      },
    });
    harness.publicBlobs.seed(publicPathname, bytes, 'image/webp', 'public-etag');

    await expect(harness.operations.getDraftAssetPreview(request, {
      schemaVersion: 1,
      data: { draftId: claim.draftId, assetId: draftAssetId, contentVersion: '0'.repeat(64) },
    })).rejects.toMatchObject({ code: 'ASSET_NOT_FOUND' });
    expect(harness.publicBlobs.methods()).toEqual([]);
    expect(harness.privateBlobs.methods()).toEqual([]);
  });

  it('rejects same-length tampering before exposing a response stream', async () => {
    const expected = Uint8Array.from([1, 2, 3]);
    const harness = previewHarness({
      privateImages: {
        [claim.privateObjectId]: {
          privateObjectId: claim.privateObjectId,
          ...imageDescriptor(privatePathname, expected, 'etag'),
        },
      },
    });
    harness.privateBlobs.seed(privatePathname, Uint8Array.from([3, 2, 1]), 'image/webp', 'etag');

    await expect(harness.operations.getPrivatePreview(request, {
      schemaVersion: 1,
      data: { privateObjectId: claim.privateObjectId },
    })).rejects.toMatchObject({ code: 'PRIVATE_IMAGE_NOT_AVAILABLE' });
  });
});

/**
 * Maintenance over in-memory upload intents and private objects. GC deletes
 * the object row's pathname through the real delete-and-confirm callback.
 */
function maintenanceHarness(options: Readonly<{
  gcOutboxId?: string | null;
  headFailure?: unknown;
  stallHead?: true;
  runTransaction?: (operation: () => Promise<unknown>) => Promise<unknown>;
  runner?: EffectRunner;
}> = {}) {
  const blobs = memoryBlobStore({
    headFailure: options.headFailure,
    ...(options.stallHead ? { stallHead: true as const } : {}),
  });
  const deferred: string[] = [];
  const expiries: ExpireUploadRecord[] = [];
  const privateObjects = new Map<string, ServerOwnedBlobPathname>();
  const persistence: WorkshopImageMaintenancePersistence<typeof transaction> = {
    async expireUpload(_transaction, record) {
      expiries.push(record);
      return { status: 'completed', gcOutboxId: options.gcOutboxId ?? null };
    },
    async deletePrivateImage(_transaction, record, deleteBlob) {
      const pathname = privateObjects.get(record.privateObjectId);
      if (!pathname) return { status: 'terminal' };
      const failure = await deleteBlob(pathname);
      if (failure) return { status: 'retryable', failure };
      privateObjects.delete(record.privateObjectId);
      return { status: 'completed' };
    },
  };
  const runTransaction = options.runTransaction;
  const operations = createWorkshopImageAssetMaintenanceOperations({
    persistence,
    privateStore: blobs.privateStore,
    environment: 'preview',
    runTransaction: runTransaction
      ? operation => runTransaction(() => operation(transaction)) as never
      : operation => operation(transaction),
    generateId: () => '019b1022-8a8e-7a86-96e8-3d458ac37202',
    now: () => startedAt,
    deferCleanupOutbox: outboxId => deferred.push(outboxId),
    ...(options.runner === undefined ? {} : { runner: options.runner }),
  });
  return { operations, blobs, deferred, expiries, privateObjects };
}

describe('Workshop image maintenance liveness', () => {
  it('defers the exact GC handoff only after expiry commits', async () => {
    const gcOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac37208';
    const commitError = new Error('expiry commit failed');
    let commitFails = true;
    let deferredBeforeCommit: string[] | undefined;
    const harness = maintenanceHarness({
      gcOutboxId,
      runTransaction: async (operation) => {
        const result = await operation();
        deferredBeforeCommit = [...harness.deferred];
        if (commitFails) throw commitError;
        return result;
      },
    });

    await expect(harness.operations.runExpiryCleanup(claim.uploadIntentId)).rejects.toBe(commitError);
    expect(harness.deferred).toEqual([]);
    commitFails = false;
    await expect(harness.operations.runExpiryCleanup(claim.uploadIntentId)).resolves.toEqual({
      status: 'completed',
    });
    expect(deferredBeforeCommit).toEqual([]);
    expect(harness.expiries.at(-1)).toEqual({
      environment: 'preview',
      uploadIntentId: claim.uploadIntentId,
      now: startedAt,
      gcOutboxId: '019b1022-8a8e-7a86-96e8-3d458ac37202',
    });
    expect(harness.deferred).toEqual([gcOutboxId]);
    expect(harness.blobs.methods()).toEqual([]);
  });

  it('deletes the object row\'s pathname and confirms it is gone', async () => {
    const harness = maintenanceHarness();
    harness.privateObjects.set(claim.privateObjectId, canonicalPathname);
    harness.blobs.seed(canonicalPathname, normalizedBytes, 'image/webp', 'etag');

    await expect(harness.operations.runGcCleanup(claim.privateObjectId)).resolves.toEqual({
      status: 'completed',
    });
    expect(harness.blobs.has(canonicalPathname)).toBe(false);
    expect(harness.blobs.requests()).toEqual([
      { method: 'delete', pathname: canonicalPathname, options: { waitForCompletion: true } },
      {
        method: 'head',
        pathname: canonicalPathname,
        options: { signal: expect.any(AbortSignal) },
      },
    ]);
  });

  it('stops waiting for a deletion check after its deadline and keeps the row', async () => {
    const test = makeTestRunner();
    try {
      const harness = maintenanceHarness({ stallHead: true, runner: test.runner });
      harness.privateObjects.set(claim.privateObjectId, canonicalPathname);
      const outcome = harness.operations.runGcCleanup(claim.privateObjectId);

      await test.advance(await test.nextWakeUp());

      const settled = await outcome;
      expect(settled).toEqual({
        status: 'retryable',
        failure: {
          cause: expect.any(WorkshopAssetDeadlineExceeded),
          phase: 'blob_delete_verify',
        },
      });
      expect(settled.status === 'retryable' && readRuntimeFailureFacts(settled.failure.cause).errorType)
        .toBe('TimeoutError');
      expect(harness.privateObjects.has(claim.privateObjectId)).toBe(true);
    } finally {
      await test.dispose();
    }
  });

  it('returns the provider failure when HEAD cannot confirm deletion', async () => {
    const harness = maintenanceHarness({ headFailure: new Error('provider down') });
    harness.privateObjects.set(claim.privateObjectId, canonicalPathname);

    await expect(harness.operations.runGcCleanup(claim.privateObjectId)).resolves.toEqual({
      status: 'retryable',
      failure: {
        cause: expect.objectContaining({ message: 'provider down' }),
        phase: 'blob_delete_verify',
      },
    });
    expect(harness.privateObjects.has(claim.privateObjectId)).toBe(true);
  });
});
