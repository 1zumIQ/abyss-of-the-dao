import 'server-only';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { v7 as uuidV7 } from 'uuid';

import {
  createEd25519DymodManifestSigner,
  createEd25519DymodManifestVerifier,
  DymodArchiveVerificationContextSchemaVersion,
  readDymodArchive,
  type DymodArchiveVerificationContextV2,
  type DymodManifestSignatureVerifier,
  type DymodManifestSigner,
} from '@/modules/dymod/server';
import type {
  WorkshopActor,
} from '@/modules/identity/domain';
import { workshopPublicDownloadUrl } from '@/platform/blob';
import {
  PUBLICATION_ARTIFACT_CONTENT_TYPE,
  PUBLICATION_ASSET_CONTENT_TYPE,
  publicationBuildCodec,
  publicationBuildDataSchemaV1,
  publicationExecutionFenceSchemaV1,
  publicationWorkflowArtifactResultSchema,
  publicationWorkflowAssetResultSchema,
  publicationWorkflowAssetWorkResultSchema,
  publicationWorkflowClaimResultSchema,
  publicationWorkflowDispatchPreparationSchema,
  publicationWorkflowFailureRecordSchemaV1,
  publicationWorkflowFinalizeResultSchema,
  publicationWorkflowInputDataSchemaV1,
  publicationWorkflowPlanResultSchema,
  publicationWorkflowRunAddressSchemaV1,
  publicationAttemptIdSchema,
  publicationObjectIdSchema,
  publicationObjectUrl,
  type FrozenPublicationPlanV2,
  type PublicationBuildDataV1,
  type PublicationWorkflowDispatchPreparation,
  type PublicationWorkflowFailureAddress,
  type PublicationWorkflowFailurePhase,
  type PublicationWorkflowFence,
  type WorkshopPublicationWorkflowDispatchService,
  type WorkshopPublicationWorkflowStepService,
} from '@/modules/publication/domain';
import {
  buildReleaseArtifactBlobPathname,
  buildReleaseImageBlobPathname,
  type WorkshopBlobPlatformPort,
} from '@/platform/blob';
import { buildPublicationArtifact } from './artifact-builder';
import {
  classifyPublicationFailure,
  publicationError,
  type ClassifiedPublicationFailure,
  type PublicationExecutionPhase,
} from './errors';
import {
  verifyNormalizedPublicationImage,
} from '#workshop/provider/image';
import {
  putImmutablePrivatePublicationObject,
  putImmutablePublicationObject,
  readVerifiedPublicationSource,
} from './object-storage';
import {
  planPublicationObjects,
  type PublicationIdGenerator,
} from './planner';
import type {
  PublicationArtifactBuildRead,
  PublicationDispatchPreparation,
  PublicationFence,
  PublicationPersistenceFailureCode,
  PublicationPersistenceResult,
  PublicationStatusRead,
  RegisterManualPublicationRetryRecord,
  VerifiedPublicationEnvelope,
  WorkshopPublicationPersistence,
  WorkshopPublicationTransactionRunner,
} from './persistence';
import { projectPackageRelease } from './release-projector';
import {
  decodePersistedPublicationBuild,
  publicationCanonicalIdentity,
} from './canonical';
import {
  requirePublicationReviewAccess,
} from './publication-review-authorization';

const PUBLICATION_CACHE_CONTROL_MAX_AGE = 365 * 24 * 60 * 60;

const publicationStepAddressSchema = publicationWorkflowInputDataSchemaV1;
const publicationClaimResultSchema = publicationWorkflowClaimResultSchema;
const publicationPlanResultSchema = publicationWorkflowPlanResultSchema;
const publicationAssetResultSchema = publicationWorkflowAssetResultSchema;
const publicationArtifactResultSchema = publicationWorkflowArtifactResultSchema;
const publicationFinalizeResultSchema = publicationWorkflowFinalizeResultSchema;

export type PublicationStepFailurePhase = PublicationWorkflowFailurePhase;
export type PublicationStepFence = PublicationWorkflowFence;
export type PublicationStepFailureAddress = PublicationWorkflowFailureAddress;
export type WorkshopPublicationStepService = WorkshopPublicationWorkflowStepService;
export type PublicationDispatchServicePreparation = PublicationWorkflowDispatchPreparation;
export type WorkshopPublicationDispatchService = WorkshopPublicationWorkflowDispatchService;

export type PublicationCryptoMaterial = Readonly<{
  manifestSigner: DymodManifestSigner;
  signatureVerifier: DymodManifestSignatureVerifier;
}>;

export type PublicationCryptoPort = Readonly<{
  resolve(buildPlan: FrozenPublicationPlanV2): PublicationCryptoMaterial;
}>;

export type WorkshopPublicationAdministrationService = Readonly<{
  readPublicationStatus(releasePublicationId: string): Promise<PublicationStatusRead>;
}>;

export type WorkshopPublicationAdministrationMutationService<Transaction> = Readonly<{
  registerManualRetry(record: Readonly<{
    actor: WorkshopActor;
    transaction: Transaction;
    releasePublicationId: string;
    clientRequestId: string;
  }>): Promise<Readonly<{
    changed: boolean;
    preparation: PublicationDispatchServicePreparation;
  }>>;
}>;

export type WorkshopPublicationServices<Transaction> = Readonly<{
  stepService: WorkshopPublicationStepService;
  dispatchService: WorkshopPublicationDispatchService;
  administrationService: WorkshopPublicationAdministrationService;
  administrationMutationService: WorkshopPublicationAdministrationMutationService<Transaction>;
}>;

export type CreateWorkshopPublicationServiceOptions<Transaction> = Readonly<{
  persistence: WorkshopPublicationPersistence<Transaction>;
  runTransaction: WorkshopPublicationTransactionRunner<Transaction>;
  blobPlatform: WorkshopBlobPlatformPort;
  crypto: PublicationCryptoPort;
  generateId?: PublicationIdGenerator;
  now?: () => string;
}>;

function sha256Canonical(value: unknown): string {
  return createHash('sha256')
    .update(requireCanonicalJson(value), 'utf8')
    .digest('hex');
}

function encodePublicationBuildWithVerifiedPlan(
  data: PublicationBuildDataV1,
  buildPlanEnvelope: unknown,
): VerifiedPublicationEnvelope<PublicationBuildDataV1> {
  const normalizedEnvelope = publicationBuildCodec.encode(data);
  const envelope = Object.freeze({
    ...normalizedEnvelope,
    data: Object.freeze({
      ...normalizedEnvelope.data,
      buildPlan: buildPlanEnvelope,
    }),
  });
  const identity = publicationCanonicalIdentity(envelope);
  return Object.freeze({
    data: decodePersistedPublicationBuild(envelope, identity.sha256).data,
    envelope,
    hash: identity.sha256,
  });
}

function failureForPersistenceCode(
  code: PublicationPersistenceFailureCode,
): ReturnType<typeof publicationError> {
  switch (code) {
    case 'not_found':
      return publicationError('PUBLICATION_NOT_FOUND', {
        classification: 'publication_terminated',
        retryable: false,
      });
    case 'fence_lost':
      return publicationError('PUBLICATION_FENCE_LOST', {
        classification: 'publication_terminated',
        retryable: false,
      });
    case 'state_conflict':
      return publicationError('PUBLICATION_STATE_CONFLICT', {
        classification: 'publication_terminated',
        retryable: false,
      });
    case 'data_integrity':
      return publicationError('PUBLICATION_INPUT_INVALID', {
        classification: 'source_integrity',
        retryable: false,
      });
    case 'object_conflict':
      return publicationError('PUBLICATION_OBJECT_IDENTITY_CONFLICT', {
        classification: 'object_verification',
        retryable: false,
      });
    case 'infrastructure':
      return publicationError('PUBLICATION_INFRASTRUCTURE_FAILED', {
        classification: 'infrastructure',
        retryable: true,
      });
  }
}

function unwrap<Value>(result: PublicationPersistenceResult<Value>): Value {
  if (result.ok) return result.value;
  throw failureForPersistenceCode(result.code);
}

/**
 * Renews and mutates under one database transaction. This closes the lease
 * window between a long external operation and its fenced durable write.
 */
export async function runFencedPublicationPersistenceOperation<Transaction, Value>(
  options: Readonly<{
    persistence: Pick<WorkshopPublicationPersistence<Transaction>, 'renewLease'>;
    runTransaction: WorkshopPublicationTransactionRunner<Transaction>;
    fence: PublicationFence;
    operation: (
      transaction: Transaction,
    ) => Promise<PublicationPersistenceResult<Value>>;
  }>,
): Promise<Value> {
  return options.runTransaction(async (transaction) => {
    unwrap(await options.persistence.renewLease(transaction, options.fence));
    return unwrap(await options.operation(transaction));
  });
}

function phaseForWorkflow(
  phase: PublicationStepFailurePhase,
): PublicationExecutionPhase {
  switch (phase) {
    case 'register_attempt': return 'claim';
    case 'plan_objects': return 'planning';
    case 'publish_assets': return 'asset_copy';
    case 'build_artifact': return 'artifact_build';
    case 'finalize_publication': return 'finalization';
  }
}

function workflowPreparation(
  result: PublicationDispatchPreparation,
): PublicationDispatchServicePreparation {
  return publicationWorkflowDispatchPreparationSchema.parse(
    result.status === 'terminal'
    ? Object.freeze({ status: 'terminal' })
    : Object.freeze({
        status: 'ready',
        input: publicationStepAddressSchema.parse({
          releasePublicationId: result.releasePublicationId,
          attemptId: result.attemptId,
        }),
      }),
  );
}

export function createWorkshopPublicationService<Transaction>(
  options: CreateWorkshopPublicationServiceOptions<Transaction>,
): WorkshopPublicationServices<Transaction> {
  const {
    persistence,
    runTransaction,
    blobPlatform,
    crypto,
    generateId = uuidV7,
    now = () => new Date().toISOString(),
  } = options;

  async function renewFence(fence: PublicationFence): Promise<void> {
    await runTransaction(async (transaction) => {
      unwrap(await persistence.renewLease(transaction, fence));
    });
  }

  async function runFencedOperation<Value>(
    fence: PublicationFence,
    operation: (
      transaction: Transaction,
    ) => Promise<PublicationPersistenceResult<Value>>,
  ): Promise<Value> {
    return runFencedPublicationPersistenceOperation({
      persistence,
      runTransaction,
      fence,
      operation,
    });
  }

  async function readArtifactBuild(
    fence: PublicationFence,
  ): Promise<PublicationArtifactBuildRead> {
    return runFencedOperation(
      fence,
      (transaction) => persistence.readArtifactBuild(transaction, fence),
    );
  }

  async function readAssetWork(fence: PublicationFence) {
    return runFencedOperation(
      fence,
      (transaction) => persistence.listUnverifiedAssetObjectIds(
        transaction,
        fence,
      ),
    );
  }

  async function publishAssetObject(
    fence: PublicationFence,
    objectId: string,
  ): Promise<void> {
    const tasks = await runFencedOperation(
      fence,
      (transaction) => persistence.listAssetTasks(
        transaction,
        fence,
        [objectId],
      ),
    );
    // A retry after the verified ledger write must not re-read either Blob.
    if (tasks.length === 0) return;
    const task = tasks[0];
    if (tasks.length !== 1 || task === undefined || task.ledger.objectId !== objectId) {
      throw publicationError('PUBLICATION_INPUT_INVALID', {
        classification: 'source_integrity',
        retryable: false,
      });
    }
    if (task.ledger.environment !== blobPlatform.environment) {
      throw publicationError('PUBLICATION_CONFIGURATION_INVALID', {
        classification: 'configuration',
        retryable: false,
      });
    }
    const sourceStore = task.source.access === 'private'
      ? blobPlatform.privateStore
      : blobPlatform.publicStore;
    const source = await readVerifiedPublicationSource(sourceStore, {
      pathname: task.source.pathname,
      etag: task.source.etag,
      sha256: task.source.metadata.sha256,
      byteLength: task.source.metadata.byteLength,
      contentType: task.source.metadata.mimeType,
    });
    await verifyNormalizedPublicationImage(source.bytes, task.source.metadata);
    await renewFence(fence);

    const url = publicationObjectUrl(task.ledger.publicOrigin, task.ledger.pathname);
    const destinationPathname = buildReleaseImageBlobPathname({
      packageRecordId: task.ledger.owner.packageRecordId,
      version: task.ledger.owner.version,
      sha256: task.ledger.object.sha256,
    });
    if (destinationPathname !== task.ledger.pathname) {
      throw publicationError('PUBLICATION_OBJECT_IDENTITY_CONFLICT', {
        classification: 'object_verification',
        retryable: false,
      });
    }
    const verified = await putImmutablePublicationObject({
      store: blobPlatform.publicStore,
      identity: {
        pathname: destinationPathname,
        sha256: task.ledger.object.sha256,
        byteLength: task.ledger.object.byteLength,
        contentType: PUBLICATION_ASSET_CONTENT_TYPE,
        url,
        downloadUrl: workshopPublicDownloadUrl(url),
      },
      body: source.bytes,
      cacheControlMaxAge: PUBLICATION_CACHE_CONTROL_MAX_AGE,
      validate: (readback) => verifyNormalizedPublicationImage(
        readback,
        task.ledger.object,
      ),
    });
    const destination = {
      store: 'public',
      url: verified.destination.url,
      downloadUrl: verified.destination.downloadUrl,
      etag: verified.destination.etag,
      contentType: PUBLICATION_ASSET_CONTENT_TYPE,
    } as const;
    if (task.ledger.status === 'planned') {
      await runFencedOperation(
        fence,
        (transaction) => persistence.recordObjectWritten(transaction, {
          fence,
          objectId: task.ledger.objectId,
          destination,
          writtenAt: now(),
        }),
      );
    }
    await runFencedOperation(
      fence,
      (transaction) => persistence.recordObjectVerified(transaction, {
        fence,
        objectId: task.ledger.objectId,
        destination,
        verifiedAt: now(),
      }),
    );
  }

  const stepService = Object.freeze<WorkshopPublicationStepService>({
    async registerAndClaimAttempt(rawAddress) {
      const address = publicationWorkflowRunAddressSchemaV1.parse(rawAddress);
      const claimed = unwrap(await runTransaction((transaction) => persistence.claimAttempt(
        transaction,
        address,
      )));
      return publicationClaimResultSchema.parse(
        claimed.status === 'terminal'
          ? claimed
          : { status: 'acquired', generation: claimed.lease.generation },
      );
    },

    async planObjects(rawFence) {
      const fence = publicationExecutionFenceSchemaV1.parse(rawFence);
      const planning = await runFencedOperation(
        fence,
        (transaction) => persistence.readPlanning(transaction, fence),
      );
      const inventory = planPublicationObjects(planning, generateId);
      const planned = await runFencedOperation(
        fence,
        (transaction) => persistence.planObjects(transaction, {
          fence,
          objectInventoryHash: inventory.objectInventoryHash,
          objects: inventory.objects,
          plannedAt: now(),
        }),
      );
      return publicationPlanResultSchema.parse({
        assetObjectCount: planned.objects.filter(({ object }) => object.kind === 'asset').length,
      });
    },

    async listUnverifiedAssetObjectIds(rawFence) {
      const fence = publicationExecutionFenceSchemaV1.parse(rawFence);
      const work = await readAssetWork(fence);
      return publicationWorkflowAssetWorkResultSchema.parse({
        objectIds: work.objectIds,
      });
    },

    async publishAsset(rawFence, rawObjectId) {
      const fence = publicationExecutionFenceSchemaV1.parse(rawFence);
      const objectId = publicationObjectIdSchema.parse(rawObjectId);
      await publishAssetObject(fence, objectId);
      return publicationAssetResultSchema.parse({ verifiedCount: 1 });
    },

    async buildAndPublishArtifact(rawFence) {
      const fence = publicationExecutionFenceSchemaV1.parse(rawFence);
      const read = await readArtifactBuild(fence);
      const plan = read.buildPlan.data;
      if (plan.environment !== blobPlatform.environment) {
        throw publicationError('PUBLICATION_CONFIGURATION_INVALID', {
          classification: 'configuration',
          retryable: false,
        });
      }
      const signing = crypto.resolve(plan);
      const verificationContext = Object.freeze({
        schemaVersion: DymodArchiveVerificationContextSchemaVersion,
        expectedPackage: read.submissionContent.data.package,
        packageRecordId: plan.sourceLineage.packageRecordId,
        publicBlobOrigin: plan.publicOrigin,
        trustedCatalog: read.trustedCatalog,
      }) satisfies DymodArchiveVerificationContextV2;
      const built = await buildPublicationArtifact({
        buildPlan: read.buildPlan,
        submissionContent: read.submissionContent,
        trustedCatalog: read.trustedCatalog,
        assets: read.assets.map(({ ledger }) => {
          const destination = ledger.destination;
          if (
            destination === null
            || destination.contentType !== PUBLICATION_ASSET_CONTENT_TYPE
          ) {
            throw publicationError('PUBLICATION_OBJECT_IDENTITY_INCOMPLETE', {
              classification: 'object_verification',
              retryable: false,
            });
          }
          return {
            assetId: ledger.object.assetId,
            metadata: {
              normalizerVersion: ledger.object.normalizerVersion,
              blobId: ledger.object.blobId,
              sha256: ledger.object.sha256,
              mimeType: ledger.object.mimeType,
              width: ledger.object.width,
              height: ledger.object.height,
              byteLength: ledger.object.byteLength,
            },
            destination: {
              pathname: ledger.pathname,
              url: destination.url,
              downloadUrl: destination.downloadUrl,
              etag: destination.etag,
              contentType: PUBLICATION_ASSET_CONTENT_TYPE,
              byteLength: ledger.object.byteLength,
            },
          };
        }),
        verificationContext,
        ...signing,
      });
      const frozen = await runFencedOperation(
        fence,
        async (transaction) => {
          // Re-read after the publication row is locked by renewLease. Another
          // delivery may have frozen the same deterministic output while this
          // step was building outside the transaction.
          const current = unwrap(await persistence.readArtifactBuild(
            transaction,
            fence,
          ));
          const builtAt = current.existingBuild?.data.builtAt
            ?? await persistence.readStatementTimestamp(transaction);
          const build = current.existingBuild ?? encodePublicationBuildWithVerifiedPlan(
            publicationBuildDataSchemaV1.parse({
              buildId: generateId(),
              releasePublicationId: plan.sourceLineage.releasePublicationId,
              attemptId: fence.attemptId,
              generation: fence.generation,
              buildPlan: current.buildPlan.envelope,
              buildPlanHash: current.buildPlan.hash,
              buildProfileHash: sha256Canonical(plan.buildProfile),
              objectInventoryHash: current.objectInventoryHash,
              artifactObjectId: current.artifact.objectId,
              assetObjectIds: current.assets.map(({ ledger }) => ledger.objectId).sort(),
              signedManifest: {
                manifest: built.manifest,
                sha256: built.manifestSha256,
                byteLength: built.manifestByteLength,
                signature: {
                  algorithm: built.manifest.signature.algorithm,
                  keyId: built.manifest.signature.keyId,
                  trustDomain: plan.trustDomain,
                },
              },
              artifact: {
                sha256: built.artifactSha256,
                byteLength: built.artifactByteLength,
              },
              verification: 'hostile_reader_verified',
              builtAt,
            }),
            current.buildPlan.envelope,
          );
          return persistence.freezeBuild(transaction, {
            fence,
            build,
            artifactObject: {
              kind: 'artifact',
              sha256: built.artifactSha256,
              byteLength: built.artifactByteLength,
            },
          });
        },
      );
      if (
        frozen.build.data.artifact.sha256 !== built.artifactSha256
        || frozen.build.data.artifact.byteLength !== built.artifactByteLength
        || frozen.build.data.signedManifest.sha256 !== built.manifestSha256
        || frozen.build.data.signedManifest.byteLength !== built.manifestByteLength
      ) {
        throw publicationError('PUBLICATION_OBJECT_IDENTITY_CONFLICT', {
          classification: 'artifact_build',
          retryable: false,
        });
      }
      await renewFence(fence);
      const artifactPathname = buildReleaseArtifactBlobPathname({
        packageRecordId: frozen.artifact.owner.packageRecordId,
        version: frozen.artifact.owner.version,
      });
      if (artifactPathname !== frozen.artifact.pathname) {
        throw publicationError('PUBLICATION_OBJECT_IDENTITY_CONFLICT', {
          classification: 'object_verification',
          retryable: false,
        });
      }
      const verified = await putImmutablePrivatePublicationObject({
        store: blobPlatform.privateStore,
        identity: {
          pathname: artifactPathname,
          sha256: built.artifactSha256,
          byteLength: built.artifactByteLength,
          contentType: PUBLICATION_ARTIFACT_CONTENT_TYPE,
        },
        body: Buffer.from(built.artifactBytes),
        cacheControlMaxAge: PUBLICATION_CACHE_CONTROL_MAX_AGE,
        validate: async (artifactBytes) => {
          await readDymodArchive(artifactBytes, {
            expectedSigningKeyId: plan.keyId,
            expectedArtifactSha256: built.artifactSha256,
            signatureVerifier: signing.signatureVerifier,
            verificationContext,
          });
        },
      });
      const destination = {
        store: 'private',
        url: verified.destination.url,
        etag: verified.destination.etag,
        contentType: PUBLICATION_ARTIFACT_CONTENT_TYPE,
      } as const;
      if (frozen.artifact.status === 'planned') {
        await runFencedOperation(
          fence,
          (transaction) => persistence.recordObjectWritten(transaction, {
            fence,
            objectId: frozen.artifact.objectId,
            destination,
            writtenAt: now(),
          }),
        );
      }
      await runFencedOperation(
        fence,
        (transaction) => persistence.recordObjectVerified(transaction, {
          fence,
          objectId: frozen.artifact.objectId,
          destination,
          verifiedAt: now(),
        }),
      );
      return publicationArtifactResultSchema.parse({
        artifactSha256: built.artifactSha256,
        byteLength: built.artifactByteLength,
      });
    },

    async finalizePublication(rawFence) {
      const fence = publicationExecutionFenceSchemaV1.parse(rawFence);
      const read = unwrap(await runTransaction((transaction) => (
        persistence.readFinalization(transaction, fence)
      )));
      return publicationFinalizeResultSchema.parse(unwrap(await runTransaction(
        async (transaction) => {
          const lock = unwrap(await persistence.lockFinalization(
            transaction,
            fence,
            read,
          ));
          const release = projectPackageRelease(read, lock.publishedAt);
          return persistence.finalize(transaction, { fence, release });
        },
      )));
    },

    classifyFailure(phase, error): ClassifiedPublicationFailure {
      return classifyPublicationFailure(phaseForWorkflow(phase), error);
    },

    async recordExecutionFailure(record) {
      const parsed = publicationWorkflowFailureRecordSchemaV1.parse(record);
      await runTransaction(async (transaction) => {
        if (parsed.address.generation !== null) {
          const fence = publicationExecutionFenceSchemaV1.parse(parsed.address);
          unwrap(await persistence.renewLease(transaction, fence));
        }
        unwrap(await persistence.recordFailure(transaction, {
          releasePublicationId: parsed.address.releasePublicationId,
          attemptId: parsed.address.attemptId,
          generation: parsed.address.generation,
          workflowRunId: parsed.address.workflowRunId,
          failure: parsed.failure,
          failedAt: now(),
        }));
      });
    },
  });

  const dispatchService = Object.freeze<WorkshopPublicationDispatchService>({
    async prepareWorkflowDispatch(releasePublicationId) {
      return workflowPreparation(unwrap(await runTransaction((transaction) => (
        persistence.prepareWorkflowDispatch(transaction, releasePublicationId)
      ))));
    },
    async recordWorkflowStarted(record) {
      const parsed = publicationWorkflowRunAddressSchemaV1.parse(record);
      unwrap(await runTransaction((transaction) => persistence.recordWorkflowStarted(
        transaction,
        {
          ...parsed,
          recordedAt: now(),
        },
      )));
    },
    async recordWorkflowStartFailure(record) {
      const classified = classifyPublicationFailure('workflow_start', record.error);
      unwrap(await runTransaction((transaction) => persistence.recordStartFailure(
        transaction,
        {
          releasePublicationId: record.releasePublicationId,
          attemptId: record.attemptId,
          failure: classified.failure,
          failedAt: now(),
        },
      )));
    },
  });

  const administrationService: WorkshopPublicationAdministrationService = Object.freeze({
    async readPublicationStatus(releasePublicationId) {
      return unwrap(await runTransaction((transaction) => persistence.readStatus(
        transaction,
        releasePublicationId,
      )));
    },
  });

  const administrationMutationService:
  WorkshopPublicationAdministrationMutationService<Transaction> = Object.freeze({
    async registerManualRetry(record) {
      const status = unwrap(await persistence.readStatus(
        record.transaction,
        record.releasePublicationId,
      ));
      requirePublicationReviewAccess(record.actor, status.packageId);
      const retry: RegisterManualPublicationRetryRecord = {
        releasePublicationId: record.releasePublicationId,
        initiatedByProfileId: record.actor.profileId,
        attemptId: publicationAttemptIdSchema.parse(record.clientRequestId),
      };
      const registration = unwrap(await persistence.registerManualRetry(
        record.transaction,
        retry,
      ));
      return Object.freeze({
        changed: registration.changed,
        preparation: workflowPreparation(registration.preparation),
      });
    },
  });

  return Object.freeze({
    stepService,
    dispatchService,
    administrationService,
    administrationMutationService,
  });
}

export function createPublicationCryptoPort(input: Readonly<{
  signingKeys: Parameters<typeof createEd25519DymodManifestSigner>[0] extends never
    ? never
    : Readonly<{
        trustDomain: 'preview' | 'production';
        requireSigningKey(keyId: string): Parameters<
          typeof createEd25519DymodManifestSigner
        >[0];
      }>;
  trustedPublicKeys: Parameters<typeof createEd25519DymodManifestVerifier>[0];
}>): PublicationCryptoPort {
  return Object.freeze({
    resolve(buildPlan) {
      if (
        input.signingKeys.trustDomain !== buildPlan.trustDomain
        || input.trustedPublicKeys.trustDomain !== buildPlan.trustDomain
      ) {
        throw publicationError('PUBLICATION_CONFIGURATION_INVALID', {
          classification: 'configuration',
          retryable: false,
        });
      }
      return Object.freeze({
        manifestSigner: createEd25519DymodManifestSigner(
          input.signingKeys.requireSigningKey(buildPlan.keyId),
        ),
        signatureVerifier: createEd25519DymodManifestVerifier(input.trustedPublicKeys),
      });
    },
  });
}
