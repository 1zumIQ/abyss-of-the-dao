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
  type WorkshopBlobReadPlatformPort,
  type WorkshopBlobStorePort,
} from '@daoyuan/blob/workshop';

import {
  createWorkshopImageAssetMaintenanceOperations,
} from './maintenance-operations';
import {
  createWorkshopImageNormalizationOperations,
  type WorkshopImageNormalizer,
  type WorkshopImageSourceOpener,
  type WorkshopImageSupersededFailureReporter,
} from './normalization-operations';
import type {
  NormalizeImageAdmission,
  NormalizeImageClaim,
  PersistedPrivateImageObject,
  WorkshopImageNormalizationPersistence,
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
  leaseId: '019b1022-8a8e-7a86-96e8-3d458ac37202',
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
function mutationIdentity(): WorkshopRequestIdentity<typeof transaction> {
  return {
    readActor: vi.fn(async () => actor),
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

function sourceOf(
  bytes: Uint8Array,
  mediaType: WorkshopSourceImageMediaType = 'image/png',
): WorkshopImageSourceOpener {
  return () => ({ byteLength: bytes.byteLength, mediaType, readBytes: async () => bytes });
}

function normalizationHarness(overrides: Readonly<{
  persistence?: Partial<WorkshopImageNormalizationPersistence<typeof transaction>>;
  privateStore?: Partial<WorkshopBlobStorePort<'private'>>;
  normalizeImage?: Parameters<typeof createWorkshopImageNormalizationOperations<
    typeof transaction
  >>[0]['normalizeImage'];
  deferCleanupOutbox?: (outboxId: string) => void;
  now?: () => Date;
  reportSupersededFailure?: WorkshopImageSupersededFailureReporter;
}> = {}) {
  const stages: string[] = [];
  const persistence: WorkshopImageNormalizationPersistence<typeof transaction> = {
    authorizeNormalization: vi.fn(async () => ({ ok: true, value: admission } as const)),
    rejectNormalization: vi.fn(async () => ({
      ok: true,
      value: { gcOutboxId: null },
    } as const)),
    claimNormalization: vi.fn(async () => ({ ok: true, value: claim } as const)),
    planNormalizedImage: vi.fn(async () => ({ ok: true, value: plannedObject } as const)),
    finalizeNormalization: vi.fn(async () => ({
      ok: true,
      value: { metadata: normalizedMetadata },
    } as const)),
    failNormalization: vi.fn(async () => ({
      ok: true,
      value: { gcOutboxId: null },
    } as const)),
    ...overrides.persistence,
  };
  const privateStore: WorkshopBlobStorePort<'private'> = {
    access: 'private',
    get: vi.fn(async () => null),
    head: vi.fn(async () => null),
    put: vi.fn(async () => ({
      pathname: canonicalPathname,
      url: 'https://private.example/canonical',
      contentType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      contentDisposition: 'inline',
      etag: 'canonical-etag',
      verifiedSha256: normalizedSha256,
    })),
    delete: vi.fn(async () => undefined),
    ...overrides.privateStore,
  };
  return {
    persistence,
    privateStore,
    stages,
    operations: createWorkshopImageNormalizationOperations({
      persistence,
      requestIdentity: mutationIdentity(),
      blobPlatform: { environment: 'preview', privateStore },
      runTransaction: operation => operation(transaction),
      normalizeImage: overrides.normalizeImage ?? (async () => ({
        bytes: normalizedBytes,
        metadata: normalizedMetadata,
      })),
      generateId: () => '019b1022-8a8e-7a86-96e8-3d458ac37209',
      now: overrides.now ?? (() => new Date('2029-01-01T00:00:00.000Z')),
      deferCleanupOutbox: overrides.deferCleanupOutbox,
      runStage: (stage, operation) => {
        stages.push(stage);
        return operation();
      },
      reportSupersededFailure: overrides.reportSupersededFailure,
    }),
  };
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
    const harness = normalizationHarness({
      persistence: {
        finalizeNormalization: vi.fn(async () => ({
          ok: false,
          code: 'UPLOAD_INTENT_STATE_CONFLICT',
        } as const)),
      },
    });
    const failingStages: string[] = [];
    const operations = createWorkshopImageNormalizationOperations({
      persistence: harness.persistence,
      requestIdentity: mutationIdentity(),
      blobPlatform: { environment: 'preview', privateStore: harness.privateStore },
      runTransaction: operation => operation(transaction),
      normalizeImage: async () => ({ bytes: normalizedBytes, metadata: normalizedMetadata }),
      generateId: () => '019b1022-8a8e-7a86-96e8-3d458ac37209',
      now: () => new Date('2029-01-01T00:00:00.000Z'),
      runStage: async (stage, operation) => {
        try {
          return await operation();
        } catch (error) {
          failingStages.push(stage);
          throw error;
        }
      },
    });

    await expect(operations.normalizeUpload(request, normalizeCommand, sourceOf(Uint8Array.of(1))))
      .rejects.toMatchObject({ code: 'UPLOAD_INTENT_STATE_CONFLICT' });
    expect(failingStages[0]).toBe('image_finalize');
  });

  it('keeps a normalization failure when recording that failure also fails', async () => {
    const reportSupersededFailure = vi.fn<WorkshopImageSupersededFailureReporter>();
    const settlementError = new Error('database unavailable while recording failure');
    const providerError = new Error('provider transform failed');
    const harness = normalizationHarness({
      normalizeImage: async () => { throw providerError; },
      persistence: { failNormalization: vi.fn(async () => { throw settlementError; }) },
      reportSupersededFailure,
    });

    await expect(harness.operations.normalizeUpload(
      request, normalizeCommand, sourceOf(Uint8Array.of(1)),
    )).rejects.toBe(settlementError);

    expect(reportSupersededFailure).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ code: 'NORMALIZATION_FAILED', cause: providerError }),
      'image_failure_settlement',
      request,
    );
    expect(harness.stages.slice(-1)).toEqual(['image_failure_settlement']);
  });

  it('keeps a rejected source when terminalizing its intent fails', async () => {
    const reportSupersededFailure = vi.fn<WorkshopImageSupersededFailureReporter>();
    const settlementError = new Error('database unavailable while rejecting intent');
    const harness = normalizationHarness({
      persistence: { rejectNormalization: vi.fn(async () => { throw settlementError; }) },
      reportSupersededFailure,
    });

    await expect(harness.operations.normalizeUpload(request, normalizeCommand, () => ({
      byteLength: 1, mediaType: 'image/jpeg', readBytes: async () => Uint8Array.of(1),
    }))).rejects.toBe(settlementError);

    expect(reportSupersededFailure).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ code: 'SOURCE_MEDIA_TYPE_MISMATCH' }),
      'image_intent_rejection',
      request,
    );
    expect(harness.persistence.claimNormalization).not.toHaveBeenCalled();
  });

  it('does not report a superseded failure when settlement succeeds', async () => {
    const reportSupersededFailure = vi.fn<WorkshopImageSupersededFailureReporter>();
    const harness = normalizationHarness({
      normalizeImage: async () => { throw new Error('provider transform failed'); },
      reportSupersededFailure,
    });

    await expect(harness.operations.normalizeUpload(
      request, normalizeCommand, sourceOf(Uint8Array.of(1)),
    )).rejects.toMatchObject({ code: 'NORMALIZATION_FAILED' });
    expect(reportSupersededFailure).not.toHaveBeenCalled();
  });
});

describe('Workshop image normalization admission', () => {
  it('authorizes the current reserved intent before opening its source', async () => {
    const harness = normalizationHarness();
    const openSource = vi.fn(() => {
      expect(harness.persistence.authorizeNormalization).toHaveBeenCalledOnce();
      return sourceOf(Uint8Array.of(1))();
    });

    await expect(harness.operations.normalizeUpload(request, normalizeCommand, openSource))
      .resolves.toMatchObject({ data: { status: 'ready' } });
    expect(openSource).toHaveBeenCalledOnce();
    expect(harness.persistence.authorizeNormalization).toHaveBeenCalledWith(transaction, {
      actor,
      environment: 'preview',
      uploadIntentId: claim.uploadIntentId,
      authorizedAt: new Date('2029-01-01T00:00:00.000Z'),
    });
    expect(harness.persistence.rejectNormalization).not.toHaveBeenCalled();
  });

  it('does not open the source or reject when authorization fails', async () => {
    const harness = normalizationHarness({
      persistence: {
        authorizeNormalization: vi.fn(async () => ({
          ok: false,
          code: 'UPLOAD_INTENT_NOT_FOUND',
        } as const)),
      },
    });
    const openSource = vi.fn(sourceOf(Uint8Array.of(1)));

    await expect(harness.operations.normalizeUpload(request, normalizeCommand, openSource))
      .rejects.toMatchObject({ code: 'UPLOAD_INTENT_NOT_FOUND' });
    expect(openSource).not.toHaveBeenCalled();
    expect(harness.persistence.rejectNormalization).not.toHaveBeenCalled();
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
    const readBytes = vi.fn(async () => bytes);

    await expect(harness.operations.normalizeUpload(request, normalizeCommand, () => ({
      byteLength: bytes.byteLength,
      mediaType,
      readBytes,
    }))).rejects.toMatchObject({ code });
    expect(readBytes).not.toHaveBeenCalled();
    expect(harness.persistence.rejectNormalization).toHaveBeenCalledOnce();
    expect(harness.persistence.claimNormalization).not.toHaveBeenCalled();
  });

  it('rejects an elapsed upload deadline without reading the source', async () => {
    const harness = normalizationHarness({ now: () => admission.uploadDeadlineAt });
    const readBytes = vi.fn(async () => Uint8Array.of(1));

    await expect(harness.operations.normalizeUpload(request, normalizeCommand, () => ({
      byteLength: 1,
      mediaType: 'image/png',
      readBytes,
    }))).rejects.toMatchObject({ code: 'UPLOAD_INTENT_EXPIRED' });
    expect(readBytes).not.toHaveBeenCalled();
    expect(harness.persistence.rejectNormalization).toHaveBeenCalledOnce();
    expect(harness.persistence.claimNormalization).not.toHaveBeenCalled();
  });

  it('stops reading the source when the caller disconnects', async () => {
    const abort = new AbortController();
    const disconnect = new DOMException('caller disconnected', 'AbortError');
    const harness = normalizationHarness();
    let readSignal: AbortSignal | undefined;

    await expect(harness.operations.normalizeUpload(
      new Request(request, { signal: abort.signal }),
      normalizeCommand,
      () => ({
        byteLength: 1,
        mediaType: 'image/png',
        readBytes: async (signal) => {
          readSignal = signal;
          abort.abort(disconnect);
          throw signal.reason;
        },
      }),
    )).rejects.toBe(disconnect);
    expect(readSignal?.reason).toBe(disconnect);
    expect(harness.persistence.rejectNormalization).toHaveBeenCalledOnce();
    expect(harness.persistence.claimNormalization).not.toHaveBeenCalled();
  });

  it.each([
    ['the remaining upload deadline', 5_000, 5_000],
    [
      'one upload window when the stored deadline is further away',
      365 * 24 * 60 * 60 * 1_000,
      WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS,
    ],
  ])('expires a source read after %s', async (_label, remainingMs, expiresAfterMs) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const harness = normalizationHarness({
        now: () => new Date(admission.uploadDeadlineAt.getTime() - remainingMs),
      });
      let readSignal: AbortSignal | undefined;
      const outcome = harness.operations.normalizeUpload(request, normalizeCommand, () => ({
        byteLength: 1,
        mediaType: 'image/png',
        readBytes: signal => new Promise<Uint8Array>((_resolve, reject) => {
          readSignal = signal;
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        }),
      })).then(
        value => ({ status: 'fulfilled' as const, value }),
        error => ({ status: 'rejected' as const, error }),
      );
      await vi.advanceTimersByTimeAsync(0);
      expect(readSignal?.aborted).toBe(false);

      await vi.advanceTimersByTimeAsync(expiresAfterMs - 1);
      expect(readSignal?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);

      await expect(outcome).resolves.toMatchObject({
        status: 'rejected',
        error: { code: 'UPLOAD_INTENT_EXPIRED' },
      });
      expect(harness.persistence.rejectNormalization).toHaveBeenCalledOnce();
      expect(harness.persistence.claimNormalization).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('durably rejects an unacceptable source and defers only committed GC work', async () => {
    const gcOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac37210';
    const deferCleanupOutbox = vi.fn();
    const framingFailure = new Error('transport framing rejected');
    const harness = normalizationHarness({
      persistence: {
        rejectNormalization: vi.fn(async () => ({
          ok: true,
          value: { gcOutboxId },
        } as const)),
      },
      deferCleanupOutbox,
    });

    await expect(harness.operations.normalizeUpload(request, normalizeCommand, () => {
      throw framingFailure;
    })).rejects.toBe(framingFailure);
    expect(harness.persistence.rejectNormalization).toHaveBeenCalledWith(transaction, {
      actor,
      environment: 'preview',
      uploadIntentId: claim.uploadIntentId,
      rejectedAt: new Date('2029-01-01T00:00:00.000Z'),
      gcOutboxId: '019b1022-8a8e-7a86-96e8-3d458ac37209',
    });
    expect(deferCleanupOutbox).toHaveBeenCalledWith(gcOutboxId);
  });

  it('keeps the source failure when a concurrent settlement already terminalized the intent', async () => {
    const harness = normalizationHarness({
      persistence: {
        rejectNormalization: vi.fn(async () => ({
          ok: false,
          code: 'UPLOAD_INTENT_STATE_CONFLICT',
        } as const)),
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
    const deferCleanupOutbox = vi.fn();
    const harness = normalizationHarness({
      persistence: {
        claimNormalization: vi.fn(async () => ({
          ok: false,
          code: 'NORMALIZATION_CAPACITY_EXCEEDED',
        } as const)),
      },
      deferCleanupOutbox,
    });

    await expect(harness.operations.normalizeUpload(request, normalizeCommand, sourceOf(Uint8Array.of(1)))).rejects.toMatchObject({ code: 'NORMALIZATION_CAPACITY_EXCEEDED' });
    expect(harness.persistence.rejectNormalization).toHaveBeenCalledOnce();
    expect(harness.persistence.failNormalization).not.toHaveBeenCalled();
    expect(harness.privateStore.put).not.toHaveBeenCalled();
  });

  it('finalizes an attested canonical write without a provider readback', async () => {
    const normalizeImage = vi.fn(async () => ({
      bytes: normalizedBytes,
      metadata: normalizedMetadata,
    }));
    const harness = normalizationHarness({ normalizeImage });

    await expect(harness.operations.normalizeUpload(request, normalizeCommand, sourceOf(Uint8Array.of(1)))).resolves.toMatchObject({
      data: {
        status: 'ready',
        mimeType: 'image/webp',
      },
    });
    expect(normalizeImage).toHaveBeenCalledWith({
      bytes: Uint8Array.of(1),
      declaredMediaType: 'image/png',
    }, expect.objectContaining({
      signal: expect.any(AbortSignal),
      timeoutMs: expect.any(Number),
    }));
    expect(harness.persistence.claimNormalization).toHaveBeenCalledWith(transaction, {
      actor,
      environment: 'preview',
      uploadIntentId: claim.uploadIntentId,
      leaseId: '019b1022-8a8e-7a86-96e8-3d458ac37209',
      claimedAt: new Date('2029-01-01T00:00:00.000Z'),
      receivedByteLength: 1,
      receivedMediaType: 'image/png',
    });
    expect(harness.privateStore.put).toHaveBeenCalledOnce();
    expect(harness.privateStore.get).not.toHaveBeenCalled();
    expect(harness.persistence.finalizeNormalization).toHaveBeenCalledOnce();
  });

  it('finalizes a canonical write when the provider does not offer SHA attestation', async () => {
    const harness = normalizationHarness({
      privateStore: {
        put: vi.fn(async () => ({
          pathname: canonicalPathname,
          url: 'https://private.example/canonical',
          contentType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
          contentDisposition: 'inline',
          etag: 'canonical-etag',
        })),
      },
    });

    await expect(harness.operations.normalizeUpload(request, normalizeCommand, sourceOf(Uint8Array.of(1)))).resolves.toMatchObject({ data: { status: 'ready' } });
    expect(harness.persistence.finalizeNormalization).toHaveBeenCalledOnce();
    expect(harness.persistence.failNormalization).not.toHaveBeenCalled();
  });

  it('passes one absolute signal to PUT and does not finalize after it aborts', async () => {
    const abort = new AbortController();
    const callerRequest = new Request(request, { signal: abort.signal });
    let normalizerSignal: AbortSignal | undefined;
    let putSignal: AbortSignal | undefined;
    const normalizeImage = vi.fn<WorkshopImageNormalizer>(async (
      _input,
      options,
    ) => {
      normalizerSignal = options?.signal;
      return { bytes: normalizedBytes, metadata: normalizedMetadata };
    });
    const put = vi.fn<WorkshopBlobStorePort<'private'>['put']>(async (input) => {
      putSignal = input.signal;
      abort.abort(new DOMException('caller disconnected', 'AbortError'));
      return {
        pathname: canonicalPathname,
        url: 'https://private.example/canonical',
        contentType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
        contentDisposition: 'inline',
        etag: 'canonical-etag',
      };
    });
    const harness = normalizationHarness({
      normalizeImage,
      privateStore: { put },
    });

    await expect(harness.operations.normalizeUpload(
      callerRequest,
      normalizeCommand,
      sourceOf(Uint8Array.of(1)),
    )).rejects.toMatchObject({ code: 'NORMALIZATION_FAILED' });
    expect(putSignal).toBe(normalizerSignal);
    expect(putSignal?.aborted).toBe(true);
    expect(harness.persistence.finalizeNormalization).not.toHaveBeenCalled();
    expect(harness.persistence.failNormalization).toHaveBeenCalledOnce();
  });

  it('settles a cancelled provider write as failure even after the upload deadline', async () => {
    const startedAt = new Date('2029-01-01T00:00:00.000Z');
    const uploadDeadlineAt = new Date(startedAt.getTime() + 3 * 60 * 1_000);
    const clock = { value: startedAt };
    const abort = new AbortController();
    const callerRequest = new Request(request, { signal: abort.signal });
    let settleProvider!: (
      value: Awaited<ReturnType<WorkshopBlobStorePort<'private'>['put']>>,
    ) => void;
    const put = vi.fn<WorkshopBlobStorePort<'private'>['put']>(() => new Promise((resolve) => {
      settleProvider = resolve;
    }));
    const lateClaim = Object.freeze({ ...claim, uploadDeadlineAt });
    const harness = normalizationHarness({
      persistence: {
        claimNormalization: vi.fn(async () => ({ ok: true, value: lateClaim } as const)),
      },
      privateStore: { put },
      now: () => new Date(clock.value),
    });
    const outcome = harness.operations.normalizeUpload(
      callerRequest,
      normalizeCommand,
      sourceOf(Uint8Array.of(1)),
    ).then(
      value => ({ status: 'fulfilled' as const, value }),
      error => ({ status: 'rejected' as const, error }),
    );
    await vi.waitFor(() => expect(put).toHaveBeenCalledOnce());

    abort.abort(new DOMException('caller disconnected', 'AbortError'));
    await Promise.resolve();
    expect(harness.persistence.failNormalization).not.toHaveBeenCalled();
    expect(harness.persistence.finalizeNormalization).not.toHaveBeenCalled();

    clock.value = new Date(uploadDeadlineAt.getTime() + 1);
    settleProvider({
      pathname: canonicalPathname,
      url: 'https://private.example/canonical',
      contentType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      contentDisposition: 'inline',
      etag: 'canonical-etag',
      verifiedSha256: normalizedSha256,
    });
    await expect(outcome).resolves.toMatchObject({
      status: 'rejected',
      error: { code: 'NORMALIZATION_FAILED' },
    });
    expect(harness.persistence.finalizeNormalization).not.toHaveBeenCalled();
    expect(harness.persistence.failNormalization).toHaveBeenCalledWith(transaction, {
      claim: lateClaim,
      failureCode: 'NORMALIZATION_FAILED',
      failedAt: clock.value,
      gcOutboxId: '019b1022-8a8e-7a86-96e8-3d458ac37209',
    });
  });

  it('records failure without a provider readback when the canonical PUT fails', async () => {
    const put = vi.fn(async () => {
      throw new Error('provider rejected write');
    });
    const harness = normalizationHarness({
      privateStore: { put },
    });

    await expect(harness.operations.normalizeUpload(
      request,
      normalizeCommand,
      sourceOf(Uint8Array.of(1)),
    )).rejects.toMatchObject({ code: 'NORMALIZATION_FAILED' });
    expect(put).toHaveBeenCalledOnce();
    expect(harness.privateStore.get).not.toHaveBeenCalled();
    expect(harness.persistence.failNormalization).toHaveBeenCalledOnce();
    expect(harness.persistence.finalizeNormalization).not.toHaveBeenCalled();
  });

  it('preserves the provider failure when expiry has already settled the intent', async () => {
    const providerFailure = new WorkshopImageError(
      'NORMALIZATION_PROVIDER_UNAVAILABLE',
      'provider unavailable',
    );
    const harness = normalizationHarness({
      persistence: {
        failNormalization: vi.fn(async () => ({
          ok: false,
          code: 'UPLOAD_INTENT_STATE_CONFLICT',
        } as const)),
      },
      privateStore: {
        put: vi.fn(async () => { throw providerFailure; }),
      },
    });

    await expect(harness.operations.normalizeUpload(request, normalizeCommand, sourceOf(Uint8Array.of(1)))).rejects.toBe(providerFailure);
    expect(harness.persistence.failNormalization).toHaveBeenCalledOnce();
    expect(harness.persistence.finalizeNormalization).not.toHaveBeenCalled();
  });

  it('rejects an invalid provider write result without a provider readback', async () => {
    const harness = normalizationHarness({
      privateStore: {
        put: vi.fn(async () => ({
          pathname: canonicalPathname,
          url: 'https://private.example/canonical',
          contentType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
          contentDisposition: 'inline',
          etag: 'canonical-etag',
          verifiedSha256: '0'.repeat(64),
        })),
      },
    });

    await expect(harness.operations.normalizeUpload(request, normalizeCommand, sourceOf(Uint8Array.of(1)))).rejects.toMatchObject({ code: 'NORMALIZATION_FAILED' });
    expect(harness.privateStore.put).toHaveBeenCalledOnce();
    expect(harness.privateStore.get).not.toHaveBeenCalled();
    expect(harness.persistence.failNormalization).toHaveBeenCalledOnce();
  });

  it('releases the claim without planning when its absolute upload deadline has elapsed',
    async () => {
      const expiredClaim = Object.freeze({
        ...claim,
        uploadDeadlineAt: new Date('2028-12-31T23:59:59.999Z'),
      });
      const normalizeImage = vi.fn();
      const harness = normalizationHarness({
        persistence: {
          claimNormalization: vi.fn(async () => ({
            ok: true,
            value: expiredClaim,
          } as const)),
        },
        normalizeImage,
      });

      await expect(harness.operations.normalizeUpload(request, normalizeCommand, sourceOf(Uint8Array.of(1)))).rejects.toMatchObject({ code: 'UPLOAD_INTENT_EXPIRED' });
      expect(normalizeImage).not.toHaveBeenCalled();
      expect(harness.persistence.planNormalizedImage).not.toHaveBeenCalled();
      expect(harness.privateStore.put).not.toHaveBeenCalled();
      expect(harness.persistence.failNormalization).toHaveBeenCalledOnce();
    });

  it('records deterministic failure and defers only its committed cleanup handoff', async () => {
    const gcOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac37210';
    const deferCleanupOutbox = vi.fn();
    const harness = normalizationHarness({
      normalizeImage: async () => {
        throw new WorkshopImageError('SOURCE_DECODE_FAILED', 'bad source');
      },
      persistence: {
        failNormalization: vi.fn(async () => ({
          ok: true,
          value: { gcOutboxId },
        } as const)),
      },
      deferCleanupOutbox,
    });

    await expect(harness.operations.normalizeUpload(request, normalizeCommand, sourceOf(Uint8Array.of(1)))).rejects.toMatchObject({ code: 'SOURCE_DECODE_FAILED' });
    expect(harness.persistence.failNormalization).toHaveBeenCalledOnce();
    expect(deferCleanupOutbox).toHaveBeenCalledWith(gcOutboxId);
    expect(harness.privateStore.delete).not.toHaveBeenCalled();
  });
});

function readIdentity(): WorkshopReadOnlyRequestIdentity<typeof transaction> {
  return {
    readActor: vi.fn(async () => actor),
    async withReadOnlyActor(_request, callback) {
      return { actor, result: await callback(actor, transaction) };
    },
  };
}

function blobRead(
  pathname: ServerOwnedBlobPathname,
  bytes: Uint8Array,
  contentType: string,
  etag: string,
) {
  return {
    metadata: {
      pathname,
      url: 'https://blob.example/image',
      contentType,
      contentDisposition: 'inline',
      cacheControl: 'private, no-store',
      etag,
      size: bytes.byteLength,
      uploadedAt: new Date(0),
    },
    stream: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    }),
  };
}

describe('Workshop image preview streaming', () => {
  it('buffers and verifies the complete private image before exposing a new stream', async () => {
    const bytes = Uint8Array.from([1, 2, 3]);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const pathname = 'private/packages/p/drafts/d/image.webp' as ServerOwnedBlobPathname;
    const privateGet = vi.fn(async () => blobRead(pathname, bytes, 'image/webp', 'etag'));
    const operations = createWorkshopImagePreviewOperations({
      persistence: {
        getPreviewDescriptor: vi.fn(async () => ({
          ok: true,
          value: {
            privateObjectId: claim.privateObjectId,
            pathname,
            blobId: `sha256:${sha256}`,
            sha256,
            mimeType: 'image/webp',
            width: 1,
            height: 1,
            byteLength: bytes.byteLength,
            etag: 'etag',
          },
        } as const)),
        getDraftAssetPreviewDescriptor: vi.fn(),
      },
      requestIdentity: readIdentity(),
      blobPlatform: {
        environment: 'preview',
        publicStore: { access: 'public', get: vi.fn() },
        privateStore: { access: 'private', get: privateGet },
      } as unknown as WorkshopBlobReadPlatformPort,
    });

    const preview = await operations.getPrivatePreview(request, {
      schemaVersion: 1,
      data: { privateObjectId: claim.privateObjectId },
    });
    const reader = preview.stream.getReader();
    const firstChunk = await reader.read();
    expect(firstChunk.done).toBe(false);
    expect(Uint8Array.from(firstChunk.value ?? [])).toEqual(bytes);
  });

  it('opens inherited Draft assets only from the public store', async () => {
    const bytes = Uint8Array.from([4, 5, 6]);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const pathname = 'registry/releases/p/asset.webp' as ServerOwnedBlobPathname;
    const publicGet = vi.fn(async () => blobRead(pathname, bytes, 'image/webp', 'public-etag'));
    const privateGet = vi.fn();
    const operations = createWorkshopImagePreviewOperations({
      persistence: {
        getPreviewDescriptor: vi.fn(),
        getDraftAssetPreviewDescriptor: vi.fn(async () => ({
          ok: true,
          value: {
            store: 'public',
            pathname,
            blobId: `sha256:${sha256}`,
            sha256,
            mimeType: 'image/webp',
            width: 1,
            height: 1,
            byteLength: bytes.byteLength,
            etag: 'public-etag',
          },
        } as const)),
      },
      requestIdentity: readIdentity(),
      blobPlatform: {
        environment: 'preview',
        publicStore: { access: 'public', get: publicGet },
        privateStore: { access: 'private', get: privateGet },
      } as unknown as WorkshopBlobReadPlatformPort,
    });

    await operations.getDraftAssetPreview(request, {
      schemaVersion: 1,
      data: { draftId: claim.draftId, assetId: `asset_${claim.privateObjectId}`, contentVersion: sha256 },
    });
    expect(publicGet).toHaveBeenCalledOnce();
    expect(privateGet).not.toHaveBeenCalled();
  });

  it('refuses a Draft asset preview for another content version', async () => {
    const bytes = Uint8Array.from([4, 5, 6]);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const pathname = 'registry/releases/p/asset.webp' as ServerOwnedBlobPathname;
    const publicGet = vi.fn(async () => blobRead(pathname, bytes, 'image/webp', 'public-etag'));
    const privateGet = vi.fn();
    const operations = createWorkshopImagePreviewOperations({
      persistence: {
        getPreviewDescriptor: vi.fn(),
        getDraftAssetPreviewDescriptor: vi.fn(async () => ({
          ok: true,
          value: {
            store: 'public',
            pathname,
            blobId: `sha256:${sha256}`,
            sha256,
            mimeType: 'image/webp',
            width: 1,
            height: 1,
            byteLength: bytes.byteLength,
            etag: 'public-etag',
          },
        } as const)),
      },
      requestIdentity: readIdentity(),
      blobPlatform: {
        environment: 'preview',
        publicStore: { access: 'public', get: publicGet },
        privateStore: { access: 'private', get: privateGet },
      } as unknown as WorkshopBlobReadPlatformPort,
    });

    await expect(operations.getDraftAssetPreview(request, {
      schemaVersion: 1,
      data: {
        draftId: claim.draftId,
        assetId: `asset_${claim.privateObjectId}`,
        contentVersion: '0'.repeat(64),
      },
    })).rejects.toMatchObject({ code: 'ASSET_NOT_FOUND' });
    expect(publicGet).not.toHaveBeenCalled();
    expect(privateGet).not.toHaveBeenCalled();
  });

  it('rejects same-length tampering before exposing a response stream', async () => {
    const expected = Uint8Array.from([1, 2, 3]);
    const tampered = Uint8Array.from([3, 2, 1]);
    const sha256 = createHash('sha256').update(expected).digest('hex');
    const pathname = 'private/packages/p/drafts/d/image.webp' as ServerOwnedBlobPathname;
    const operations = createWorkshopImagePreviewOperations({
      persistence: {
        getPreviewDescriptor: vi.fn(async () => ({
          ok: true,
          value: {
            privateObjectId: claim.privateObjectId,
            pathname,
            blobId: `sha256:${sha256}`,
            sha256,
            mimeType: 'image/webp',
            width: 1,
            height: 1,
            byteLength: expected.byteLength,
            etag: 'etag',
          },
        } as const)),
        getDraftAssetPreviewDescriptor: vi.fn(),
      },
      requestIdentity: readIdentity(),
      blobPlatform: {
        environment: 'preview',
        publicStore: { access: 'public', get: vi.fn() },
        privateStore: {
          access: 'private',
          get: vi.fn(async () => blobRead(pathname, tampered, 'image/webp', 'etag')),
        },
      } as unknown as WorkshopBlobReadPlatformPort,
    });

    await expect(operations.getPrivatePreview(request, {
      schemaVersion: 1,
      data: { privateObjectId: claim.privateObjectId },
    })).rejects.toMatchObject({ code: 'PRIVATE_IMAGE_NOT_AVAILABLE' });
  });
});

describe('Workshop image maintenance liveness', () => {
  it('defers the exact GC handoff only after expiry commits', async () => {
    const gcOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac37208';
    const expireUpload = vi.fn(async () => ({
      status: 'completed' as const,
      gcOutboxId,
    }));
    const deferred: string[] = [];
    const commitError = new Error('expiry commit failed');
    let commitFails = true;
    const privateStore = {
      access: 'private' as const,
      get: vi.fn(),
      head: vi.fn(),
      put: vi.fn(),
      delete: vi.fn(),
    };
    const operations = createWorkshopImageAssetMaintenanceOperations({
      persistence: {
        expireUpload,
        deletePrivateImage: vi.fn(),
      },
      privateStore,
      environment: 'preview',
      runTransaction: async (operation) => {
        const result = await operation(transaction);
        expect(deferred).toEqual([]);
        if (commitFails) throw commitError;
        return result;
      },
      generateId: () => claim.leaseId,
      now: () => new Date('2029-01-01T00:00:00.000Z'),
      deferCleanupOutbox: outboxId => deferred.push(outboxId),
    });

    await expect(operations.runExpiryCleanup(claim.uploadIntentId)).rejects.toBe(commitError);
    expect(deferred).toEqual([]);
    commitFails = false;
    await expect(operations.runExpiryCleanup(claim.uploadIntentId)).resolves.toEqual({
      status: 'completed',
    });
    expect(expireUpload).toHaveBeenCalledWith(transaction, {
      environment: 'preview',
      uploadIntentId: claim.uploadIntentId,
      now: new Date('2029-01-01T00:00:00.000Z'),
      gcOutboxId: claim.leaseId,
    });
    expect(deferred).toEqual([gcOutboxId]);
    expect(privateStore.delete).not.toHaveBeenCalled();
    expect(privateStore.head).not.toHaveBeenCalled();
  });

  it('runs GC only for the pathname selected under the persistence transaction', async () => {
    const pathname = canonicalPathname;
    const remove = vi.fn(async () => undefined);
    const head = vi.fn(async () => null);
    const operations = createWorkshopImageAssetMaintenanceOperations({
      persistence: {
        expireUpload: vi.fn(),
        async deletePrivateImage(_transaction, _record, deleteBlob) {
          const failure = await deleteBlob(pathname);
          return failure ? { status: 'retryable', failure } : { status: 'completed' };
        },
      },
      privateStore: {
        access: 'private',
        get: vi.fn(),
        head,
        put: vi.fn(),
        delete: remove,
      },
      environment: 'preview',
      runTransaction: operation => operation(transaction),
      generateId: () => claim.leaseId,
      now: () => new Date('2029-01-01T00:00:00.000Z'),
    });

    await expect(operations.runGcCleanup(claim.privateObjectId)).resolves.toEqual({
      status: 'completed',
    });
    expect(remove).toHaveBeenCalledWith(pathname, { waitForCompletion: true });
    expect(head).toHaveBeenCalledWith(pathname, expect.objectContaining({
      signal: expect.any(AbortSignal),
    }));
  });

  it('returns the provider failure when HEAD cannot confirm deletion', async () => {
    const operations = createWorkshopImageAssetMaintenanceOperations({
      persistence: {
        expireUpload: vi.fn(),
        async deletePrivateImage(_transaction, _record, deleteBlob) {
          const failure = await deleteBlob(canonicalPathname);
          return failure ? { status: 'retryable', failure } : { status: 'completed' };
        },
      },
      privateStore: {
        access: 'private',
        get: vi.fn(),
        head: vi.fn(async () => { throw new Error('provider down'); }),
        put: vi.fn(),
        delete: vi.fn(async () => undefined),
      },
      environment: 'preview',
      runTransaction: operation => operation(transaction),
    });

    await expect(operations.runGcCleanup(claim.privateObjectId)).resolves.toEqual({
      status: 'retryable',
      failure: {
        cause: expect.objectContaining({ message: 'provider down' }),
        phase: 'blob_delete_verify',
      },
    });
  });
});
