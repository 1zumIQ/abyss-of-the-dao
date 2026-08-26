import 'server-only';

import {
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES,
  WorkshopImageError,
  beginImageUploadCommandCodec,
  begunImageUploadSchemaV1,
  workshopImageUploadIntentIdSchema,
  workshopSourceImageMediaTypeSchema,
  type BegunImageUploadV1,
  type WorkshopSourceImageMediaType,
} from '@/modules/assets/domain';
import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import { commitWorkshopProfileMutation } from '@/modules/identity/server/profile-persistence';
import type { WorkshopRequestIdentity } from '@/modules/identity/server/request-actor';
import {
  buildQuarantineBlobPathname,
  type ServerOwnedBlobPathname,
  type WorkshopClientUploadPolicy,
  type WorkshopClientUploadResult,
  type WorkshopPrivateBlobStorePort,
} from '@/platform/blob';
import {
  WORKSHOP_CLIENT_UPLOAD_CALLBACK_PATH,
  workshopClientUploadCallbackUrlSchema,
} from '@/platform/blob/client';
import { v7 as uuidV7 } from 'uuid';

import {
  deferCommittedCleanupOutbox,
  unwrapImagePersistenceResult,
  type WorkshopCleanupOutboxDeferrer,
  type WorkshopImageClock,
  type WorkshopImageIdGenerator,
  type WorkshopImageTransactionRunner,
} from './operation-primitives';
import type {
  PersistedUploadReservation,
  UploadCallbackDescriptor,
  UploadedImageObjectMetadata,
  WorkshopImageUploadPersistence,
} from './persistence';
import { WORKSHOP_QUARANTINE_TTL_MS } from './retention-policy';

const CLIENT_UPLOAD_TOKEN_TTL_MS = 10 * 60 * 1_000;
const CLIENT_UPLOAD_TOKEN_MAX_AGE_MS = 10 * 60 * 1_000;

export const WORKSHOP_IMAGE_UPLOAD_CALLBACK_PATH =
  WORKSHOP_CLIENT_UPLOAD_CALLBACK_PATH;
export const workshopImageUploadCallbackUrlSchema =
  workshopClientUploadCallbackUrlSchema;

type WorkshopGenerateClientTokenResult = Extract<
  WorkshopClientUploadResult,
  Readonly<{ type: 'blob.generate-client-token' }>
>;
type WorkshopUploadCompletedResult = Extract<
  WorkshopClientUploadResult,
  Readonly<{ type: 'blob.upload-completed' }>
>;

export type WorkshopImageUploadReservation = Readonly<{
  data: Readonly<{
    uploadIntentId: string;
    serverChosenUploadPathname: ServerOwnedBlobPathname;
    status: 'reserved';
    expiresAt: string;
    maximumSizeInBytes: number;
    allowedMediaTypes: typeof WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES;
  }>;
  uploadPolicy: WorkshopClientUploadPolicy;
}>;

type PreparedWorkshopImageUpload = Readonly<{
  sourceMediaType: WorkshopSourceImageMediaType;
  record: Readonly<{
    environment: 'preview' | 'production';
    draftId: string;
    clientRequestId: string;
    declaredByteLength: number;
    uploadIntentId: string;
    privateObjectId: string;
    quarantinePathname: ServerOwnedBlobPathname;
    reservedBytes: number;
    createdAt: Date;
    uploadTokenExpiresAt: Date;
    expiresAt: Date;
    expiryOutboxId: string;
  }>;
  reservation: WorkshopImageUploadReservation;
}>;

type UploadReservationSource = Readonly<{
  uploadIntentId: string;
  quarantinePathname: ServerOwnedBlobPathname;
  declaredByteLength: number;
  uploadTokenExpiresAt: Date;
  expiresAt: Date;
}>;

export type WorkshopImageUploadOperations = Readonly<{
  beginUpload: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<BegunImageUploadV1>;
  generateUploadToken: (
    request: Request,
    body: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<WorkshopGenerateClientTokenResult>;
  completeUpload: (
    request: Request,
    body: unknown,
  ) => Promise<WorkshopUploadCompletedResult>;
}>;

export type CreateWorkshopImageUploadOperationsOptions<Transaction> = Readonly<{
  persistence: WorkshopImageUploadPersistence<Transaction>;
  requestIdentity: WorkshopRequestIdentity<Transaction>;
  privateStore: WorkshopPrivateBlobStorePort;
  environment: 'preview' | 'production';
  uploadCallbackUrl: string;
  runTransaction: WorkshopImageTransactionRunner<Transaction>;
  deferCleanupOutbox?: WorkshopCleanupOutboxDeferrer;
  generateId?: WorkshopImageIdGenerator;
  now?: WorkshopImageClock;
}>;

const protocolErrorIdentities = new WeakSet<object>();

export class WorkshopImageRequestProtocolError extends Error {
  readonly code = 'WORKSHOP_IMAGE_REQUEST_PROTOCOL_INVALID';

  constructor(readonly boundary: 'request' | 'policy') {
    super(`The Workshop image upload ${boundary} is invalid`);
    this.name = 'WorkshopImageRequestProtocolError';
    protocolErrorIdentities.add(this);
  }
}

export function isAuthenticWorkshopImageRequestProtocolError(
  error: unknown,
): error is WorkshopImageRequestProtocolError {
  return typeof error === 'object'
    && error !== null
    && protocolErrorIdentities.has(error);
}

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

function normalizationPeakReservationBytes(declaredByteLength: number): number {
  return declaredByteLength + WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES;
}

export function createWorkshopImageUploadOperations<Transaction>(
  options: CreateWorkshopImageUploadOperationsOptions<Transaction>,
): WorkshopImageUploadOperations {
  const {
    persistence,
    requestIdentity,
    privateStore,
    environment: deploymentEnvironment,
    runTransaction,
    deferCleanupOutbox,
    generateId = uuidV7,
    now = () => new Date(),
  } = options;
  const uploadCallbackUrl = workshopImageUploadCallbackUrlSchema.parse(
    options.uploadCallbackUrl,
  );

  async function withMutation<Result>(
    request: Request,
    environment: Readonly<Record<string, string | undefined>> | undefined,
    mutation: (actor: WorkshopActor, transaction: Transaction) => Promise<Result>,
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

  function imageUploadPolicy(intent: Readonly<{
    uploadIntentId: string;
    quarantinePathname: ServerOwnedBlobPathname;
    declaredByteLength: number;
    uploadTokenExpiresAt: Date;
  }>): WorkshopClientUploadPolicy {
    return Object.freeze({
      pathname: intent.quarantinePathname,
      allowedContentTypes: WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES,
      maximumSizeInBytes: intent.declaredByteLength,
      validUntil: intent.uploadTokenExpiresAt.getTime(),
      tokenPayload: intent.uploadIntentId,
      callbackUrl: uploadCallbackUrl,
    });
  }

  function projectUploadReservation(
    intent: UploadReservationSource,
  ): WorkshopImageUploadReservation {
    return Object.freeze({
      data: Object.freeze({
        uploadIntentId: intent.uploadIntentId,
        serverChosenUploadPathname: intent.quarantinePathname,
        status: 'reserved',
        expiresAt: intent.expiresAt.toISOString(),
        maximumSizeInBytes: WORKSHOP_RAW_IMAGE_MAX_BYTES,
        allowedMediaTypes: WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES,
      }),
      uploadPolicy: imageUploadPolicy(intent),
    });
  }

  function prepareUpload(rawCommand: unknown): PreparedWorkshopImageUpload {
    const command = beginImageUploadCommandCodec.decode(rawCommand);
    const createdAt = now();
    const uploadIntentId = generateId();
    const record = Object.freeze({
      environment: deploymentEnvironment,
      draftId: command.data.draftId,
      clientRequestId: command.data.clientRequestId,
      declaredByteLength: command.data.declaredByteLength,
      uploadIntentId,
      privateObjectId: generateId(),
      quarantinePathname: buildQuarantineBlobPathname({ uploadIntentId }),
      reservedBytes: normalizationPeakReservationBytes(command.data.declaredByteLength),
      createdAt,
      uploadTokenExpiresAt: new Date(createdAt.getTime() + CLIENT_UPLOAD_TOKEN_TTL_MS),
      expiresAt: new Date(createdAt.getTime() + WORKSHOP_QUARANTINE_TTL_MS),
      expiryOutboxId: generateId(),
    });
    return Object.freeze({
      sourceMediaType: command.data.declaredMediaType,
      record,
      reservation: projectUploadReservation(record),
    });
  }

  async function reserveUpload(
    actor: WorkshopActor,
    transaction: Transaction,
    prepared: PreparedWorkshopImageUpload,
  ): Promise<PersistedUploadReservation> {
    requireWorkshopCapability(actor, 'edit_owned_mod');
    return unwrapImagePersistenceResult(await persistence.beginUpload(transaction, {
      ...prepared.record,
      actor,
    }));
  }

  async function issueUploadGrant(
    request: Request,
    reservation: WorkshopImageUploadReservation,
    contentType: string,
  ): Promise<BegunImageUploadV1> {
    const uploadPolicy = validateClientUploadPolicy(reservation.uploadPolicy, {
      pathname: reservation.data.serverChosenUploadPathname,
      uploadIntentId: reservation.data.uploadIntentId,
      uploadCallbackUrl,
      now: now().getTime(),
    });
    const grant = await privateStore.issueUploadGrant({
      request,
      uploadPolicy,
      contentType,
      signal: request.signal,
    });
    return begunImageUploadSchemaV1.parse({
      schemaVersion: 1,
      data: { ...reservation.data, uploadGrant: grant.clientToken },
    });
  }

  async function inspectUploadedQuarantine(
    descriptor: Pick<UploadCallbackDescriptor, 'quarantinePathname' | 'declaredByteLength'>,
  ): Promise<UploadedImageObjectMetadata | null> {
    const uploaded = await privateStore.head(descriptor.quarantinePathname);
    if (!uploaded) return null;
    const mediaType = workshopSourceImageMediaTypeSchema.safeParse(uploaded.contentType);
    if (!mediaType.success) {
      throw new WorkshopImageError(
        'SOURCE_MEDIA_TYPE_UNSUPPORTED',
        'The uploaded object media type is not supported',
      );
    }
    if (
      uploaded.pathname !== descriptor.quarantinePathname
      || uploaded.size !== descriptor.declaredByteLength
    ) {
      throw new WorkshopImageError(
        'UPLOAD_DECLARED_SIZE_MISMATCH',
        'The uploaded object does not match its declared size or server-owned path',
      );
    }
    return Object.freeze({
      pathname: uploaded.pathname,
      byteLength: uploaded.size,
      contentType: mediaType.data,
      etag: uploaded.etag,
    });
  }

  async function deleteBlobAndConfirm(pathname: ServerOwnedBlobPathname): Promise<void> {
    await privateStore.delete(pathname);
    if (await privateStore.head(pathname)) {
      throw new WorkshopImageError(
        'PRIVATE_IMAGE_NOT_AVAILABLE',
        'Workshop Blob deletion could not be verified',
      );
    }
  }

  async function recordUploadCallback(uploadIntentId: string): Promise<void> {
    const descriptor = unwrapImagePersistenceResult(await runTransaction(
      (transaction) => persistence.getUploadCallbackDescriptor(
        transaction,
        deploymentEnvironment,
        uploadIntentId,
      ),
    ));
    const metadata = await inspectUploadedQuarantine(descriptor);
    if (!metadata) {
      if (descriptor.rawReconciledAt !== null) return;
      throw new WorkshopImageError(
        'QUARANTINE_OBJECT_NOT_FOUND',
        'The signed upload callback has no quarantine object',
      );
    }
    if (descriptor.rawReconciledAt !== null) {
      await deleteBlobAndConfirm(descriptor.quarantinePathname);
      return;
    }
    unwrapImagePersistenceResult(await runTransaction(
      (transaction) => persistence.recordUploadCallback(transaction, {
        environment: deploymentEnvironment,
        uploadIntentId,
        metadata,
        uploadedAt: now(),
      }),
    ));
  }

  return Object.freeze({
    async beginUpload(request, command, environment) {
      const prepared = prepareUpload(command);
      const candidate = await issueUploadGrant(
        request,
        prepared.reservation,
        prepared.sourceMediaType,
      );
      const persisted = await withMutation(
        request,
        environment,
        (actor, transaction) => reserveUpload(actor, transaction, prepared),
      );
      deferCommittedCleanupOutbox(persisted.expiryOutboxId, deferCleanupOutbox);
      if (persisted.intent.uploadIntentId === prepared.record.uploadIntentId) {
        return candidate;
      }
      return issueUploadGrant(
        request,
        projectUploadReservation(persisted.intent),
        prepared.sourceMediaType,
      );
    },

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
            async (actor, transaction) => {
              requireWorkshopCapability(actor, 'edit_owned_mod');
              const intent = unwrapImagePersistenceResult(
                await persistence.authorizeUpload(transaction, {
                  actor,
                  environment: deploymentEnvironment,
                  uploadIntentId,
                  requestedPathname,
                  now: now(),
                }),
              );
              return imageUploadPolicy(intent);
            },
          );
          return validateClientUploadPolicy(policy, {
            pathname: requestedPathname,
            uploadIntentId,
            uploadCallbackUrl,
            now: now().getTime(),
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
          await recordUploadCallback(asUploadIntentId(tokenPayload));
        },
      });
      if (result.type !== 'blob.upload-completed') {
        throw new WorkshopImageRequestProtocolError('request');
      }
      return result;
    },
  });
}
