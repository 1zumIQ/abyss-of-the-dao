import 'server-only';

import {
  attachedNormalizedImageSchemaV3,
  beginImageUploadCommandCodec,
  begunImageUploadSchemaV3,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES,
  WorkshopImageError,
  workshopImageUploadIntentIdSchema,
  type AttachedNormalizedImageV3,
  type BegunImageUploadV3,
  type CancelledImageUploadV1,
  type NormalizedImageUploadV3,
} from '@/modules/assets/domain';
import {
  commitWorkshopProfileMutation,
} from '@/modules/identity/server/profile-persistence';
import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import type { WorkshopActor } from '@/modules/identity/domain';
import { deferWorkshopCleanupOutbox } from '@/modules/cleanup/server';
import type {
  WorkshopClientUploadPolicy,
  WorkshopClientUploadResult,
  WorkshopPrivateBlobStorePort,
} from '@/platform/blob';
import {
  WORKSHOP_CLIENT_UPLOAD_CALLBACK_PATH,
  workshopClientUploadCallbackUrlSchema,
} from '@/platform/blob/client';

import type {
  WorkshopImageAssetService,
  WorkshopImageUploadReservation,
  WorkshopImagePreviewRead,
} from './service';

const CLIENT_UPLOAD_TOKEN_MAX_AGE_MS = 10 * 60 * 1_000;
export const WORKSHOP_IMAGE_UPLOAD_CALLBACK_PATH =
  WORKSHOP_CLIENT_UPLOAD_CALLBACK_PATH;

type WorkshopGenerateClientTokenResult = Extract<
  WorkshopClientUploadResult,
  Readonly<{ type: 'blob.generate-client-token' }>
>;
type WorkshopUploadCompletedResult = Extract<
  WorkshopClientUploadResult,
  Readonly<{ type: 'blob.upload-completed' }>
>;

export const workshopImageUploadCallbackUrlSchema =
  workshopClientUploadCallbackUrlSchema;

export type CreateWorkshopImageAssetRequestServiceOptions = Readonly<{
  uploadCallbackUrl: string;
  now?: () => number;
  deferCleanupOutbox?: typeof deferWorkshopCleanupOutbox;
}>;

const workshopImageRequestProtocolErrorIdentities = new WeakSet<object>();

export class WorkshopImageRequestProtocolError extends Error {
  readonly code = 'WORKSHOP_IMAGE_REQUEST_PROTOCOL_INVALID';

  constructor(readonly boundary: 'request' | 'policy') {
    super(`The Workshop image upload ${boundary} is invalid`);
    this.name = 'WorkshopImageRequestProtocolError';
    workshopImageRequestProtocolErrorIdentities.add(this);
  }
}

export function isAuthenticWorkshopImageRequestProtocolError(
  error: unknown,
): error is WorkshopImageRequestProtocolError {
  return typeof error === 'object'
    && error !== null
    && workshopImageRequestProtocolErrorIdentities.has(error);
}

export type WorkshopImageAssetRequestService = Readonly<{
  beginUpload: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<BegunImageUploadV3>;
  cancelUpload: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<CancelledImageUploadV1>;
  generateUploadToken: (
    request: Request,
    body: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<WorkshopGenerateClientTokenResult>;
  completeUpload: (
    request: Request,
    body: unknown,
  ) => Promise<WorkshopUploadCompletedResult>;
  normalizeUpload: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<NormalizedImageUploadV3>;
  attachImage: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<AttachedNormalizedImageV3>;
  /** Ready uploads become previewable only after attach creates an authorized draft reference. */
  getPreview: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<WorkshopImagePreviewRead>;
  /** Resolves both private and inherited release assets without exposing storage identity. */
  getDraftAssetPreview: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<WorkshopImagePreviewRead>;
}>;

function asUploadIntentId(value: string | null): string {
  const parsed = workshopImageUploadIntentIdSchema.safeParse(value);
  if (!parsed.success) throw new WorkshopImageRequestProtocolError('request');
  return parsed.data;
}

function validateClientUploadPolicy(
  policy: WorkshopClientUploadPolicy,
  expected: Readonly<{
    pathname: string;
    uploadIntentId: string;
    uploadCallbackUrl: string;
    now: number;
  }>,
): WorkshopClientUploadPolicy {
  const mediaTypes = [...policy.allowedContentTypes];
  const permittedTypes = [...WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES];
  if (
    policy.pathname !== expected.pathname
    || policy.tokenPayload !== expected.uploadIntentId
    || policy.callbackUrl !== expected.uploadCallbackUrl
    || !Number.isSafeInteger(policy.maximumSizeInBytes)
    || policy.maximumSizeInBytes <= 0
    || policy.maximumSizeInBytes > WORKSHOP_RAW_IMAGE_MAX_BYTES
    || policy.validUntil <= expected.now
    || policy.validUntil > expected.now + CLIENT_UPLOAD_TOKEN_MAX_AGE_MS
    || mediaTypes.length !== permittedTypes.length
    || mediaTypes.some((mediaType, index) => mediaType !== permittedTypes[index])
  ) {
    throw new WorkshopImageRequestProtocolError('policy');
  }
  return policy;
}

export function createWorkshopImageAssetRequestService<Transaction>(
  requestIdentity: WorkshopRequestIdentity<Transaction>,
  assets: WorkshopImageAssetService<Transaction>,
  privateStore: WorkshopPrivateBlobStorePort,
  rawOptions: CreateWorkshopImageAssetRequestServiceOptions,
): WorkshopImageAssetRequestService {
  const uploadCallbackUrl = workshopImageUploadCallbackUrlSchema.parse(
    rawOptions.uploadCallbackUrl,
  );
  const now = rawOptions.now ?? Date.now;
  const deferCleanupOutbox = rawOptions.deferCleanupOutbox ?? deferWorkshopCleanupOutbox;
  function deferCommittedOutbox(
    outboxId: string | null,
    environment: Readonly<Record<string, string | undefined>> | undefined,
  ): void {
    if (outboxId === null) return;
    try {
      deferCleanupOutbox(outboxId, environment ?? process.env);
    } catch {
      // Queue availability cannot replace an already committed browser response.
    }
  }
  async function issueUploadGrant(
    request: Request,
    reservation: WorkshopImageUploadReservation,
    contentType: string,
  ): Promise<BegunImageUploadV3> {
    const uploadPolicy = validateClientUploadPolicy(reservation.uploadPolicy, {
      pathname: reservation.response.data.serverChosenUploadPathname,
      uploadIntentId: reservation.response.data.uploadIntentId,
      uploadCallbackUrl,
      now: now(),
    });
    const grant = await privateStore.issueUploadGrant({
      request,
      uploadPolicy,
      contentType,
      signal: request.signal,
    });
    return begunImageUploadSchemaV3.parse({
      ...reservation.response,
      data: {
        ...reservation.response.data,
        uploadGrant: grant.clientToken,
      },
    });
  }

  async function withMutation<Result>(
    request: Request,
    environment: Readonly<Record<string, string | undefined>> | undefined,
    mutation: (
      actor: WorkshopActor,
      transaction: Transaction,
    ) => Promise<Result>,
  ): Promise<Result> {
    const outcome = await requestIdentity.withMutationActor(
      request,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await mutation(actor, transaction),
      ),
      environment,
    );
    return outcome.result;
  }

  return Object.freeze({
    async beginUpload(request, command, environment) {
      const decoded = beginImageUploadCommandCodec.decode(command);
      if (decoded.data.declaredMediaType === undefined) {
        const mutation = await withMutation(
          request,
          environment,
          (actor, transaction) => assets.beginUpload(actor, transaction, command),
        );
        deferCommittedOutbox(mutation.expiryOutboxId, environment);
        return begunImageUploadSchemaV3.parse(mutation);
      }

      const prepared = assets.prepareUpload(decoded);
      const sourceMediaType = prepared.sourceMediaType;
      if (sourceMediaType === undefined) {
        throw new WorkshopImageRequestProtocolError('policy');
      }
      const candidate = await issueUploadGrant(
        request,
        prepared.reservation,
        sourceMediaType,
      );
      const persisted = await withMutation(
        request,
        environment,
        (actor, transaction) => assets.reserveUpload(actor, transaction, prepared),
      );
      deferCommittedOutbox(persisted.expiryOutboxId, environment);
      if (persisted.intent.uploadIntentId === prepared.record.uploadIntentId) {
        return candidate;
      }
      const replay = assets.projectUploadReservation(persisted.intent);
      return issueUploadGrant(request, replay, sourceMediaType);
    },

    cancelUpload: (request, command, environment) => withMutation(
      request,
      environment,
      (actor, transaction) => assets.cancelUpload(actor, transaction, command),
    ),

    async generateUploadToken(request, body, environment) {
      const result = await privateStore.handleUpload({
        request,
        body,
        async authorize(requestedPathname, clientPayload, multipart) {
          if (multipart) throw new WorkshopImageRequestProtocolError('request');
          const uploadIntentId = asUploadIntentId(clientPayload);
          const policy = await withMutation(
            request,
            environment,
            (actor, transaction) => assets.authorizeUpload(actor, transaction, {
              requestedPathname,
              uploadIntentId,
            }),
          );
          return validateClientUploadPolicy(policy, {
            pathname: requestedPathname,
            uploadIntentId,
            uploadCallbackUrl,
            now: now(),
          });
        },
        async completed() {
          throw new WorkshopImageRequestProtocolError('request');
        },
      });
      if (result.type !== 'blob.generate-client-token') {
        throw new WorkshopImageRequestProtocolError('request');
      }
      return result;
    },

    async completeUpload(request, body) {
      const result = await privateStore.handleUpload({
        request,
        body,
        async authorize() {
          throw new WorkshopImageRequestProtocolError('request');
        },
        async completed({ tokenPayload }) {
          await assets.recordUploadCallback({
            uploadIntentId: asUploadIntentId(tokenPayload),
          });
        },
      });
      if (result.type !== 'blob.upload-completed') {
        throw new WorkshopImageRequestProtocolError('request');
      }
      return result;
    },

    async normalizeUpload(request, command, environment) {
      let claim = await withMutation(
        request,
        environment,
        (actor, transaction) => assets.claimNormalization(actor, transaction, command),
      );
      if (claim.kind === 'reserved') {
        await assets.reconcileReservedUpload(claim, { signal: request.signal });
        claim = await withMutation(
          request,
          environment,
          (actor, transaction) => assets.claimNormalization(actor, transaction, command),
        );
      }
      if (claim.kind === 'reserved') {
        throw new WorkshopImageError(
          'UPLOAD_INTENT_STATE_CONFLICT',
          'The image upload could not advance to normalization',
        );
      }
      return assets.completeNormalization(claim, { signal: request.signal });
    },

    async attachImage(request, command, environment) {
      const mutation = await withMutation(
        request,
        environment,
        (actor, transaction) => assets.attachImage(actor, transaction, command),
      );
      deferCommittedOutbox(mutation.gcOutboxId, environment);
      return attachedNormalizedImageSchemaV3.parse(mutation);
    },

    async getPreview(request, command, environment) {
      const outcome = await requestIdentity.withExistingActor(
        request,
        (actor, transaction) => assets.getPreviewDescriptor(actor, transaction, command),
        environment,
      );
      if (!outcome) {
        throw new WorkshopImageError(
          'PRIVATE_IMAGE_NOT_FOUND',
          'The requested Workshop private image does not exist',
        );
      }
      return assets.openPreview(outcome.result, { signal: request.signal });
    },

    async getDraftAssetPreview(request, command, environment) {
      const outcome = await requestIdentity.withExistingActor(
        request,
        (actor, transaction) => assets.getDraftAssetPreviewDescriptor(
          actor,
          transaction,
          command,
        ),
        environment,
      );
      if (!outcome) {
        throw new WorkshopImageError(
          'ASSET_NOT_FOUND',
          'The requested Workshop asset does not exist',
        );
      }
      return assets.openDraftAssetPreview(outcome.result, { signal: request.signal });
    },
  });
}
