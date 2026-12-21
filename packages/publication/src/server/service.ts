import 'server-only';

import { createEntryContentResolver } from '@daoyuan/assets/server/entry-content-read-operations';

import { v7 as uuidV7 } from 'uuid';

import { createEd25519DymodManifestSigner, createEd25519DymodManifestVerifier, type DymodManifestSigner } from '@daoyuan/domain/dymod/signing';
import { DymodArchiveVerificationContextSchemaVersion, type DymodArchiveVerificationContextV1, type DymodManifestSignatureVerifier } from '@daoyuan/rules/dymod-archive';
import { DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE } from '@daoyuan/domain/dymod/media-types';
import { workshopPublicDownloadUrl } from '@daoyuan/domain/assets/object-url';
import {
  type NormalizedPrivateImageMetadataV1,
} from '@daoyuan/domain/assets';
import {
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
} from '@daoyuan/domain/normalized-image';
import {
  publicationBuildCodec,
  publicationBuildDataSchemaV6,
  publicationWorkflowFailureRecordSchema,
  type PublicationBuildData,
  type PublicationWorkflowOperationPhase,
  type WorkshopPublicationWorkflowStepService,
} from '@daoyuan/publication/domain';
import {
  publicationExecutionFenceSchemaV1,
} from '@daoyuan/publication/domain/attempt';
import {
  publicationObjectIdSchema,
  publicationObjectUrl,
  isReleaseAssetPathname,
} from '@daoyuan/publication/domain/shared';
import {
  type FrozenPublicationPlan,
} from '@daoyuan/publication/domain/build-plan';
import {
  asServerOwnedPathname,
  buildReleaseArtifactBlobPathname,
  type WorkshopBlobPlatformPort,
} from '@daoyuan/blob/workshop';
import { buildPublicationArtifact } from './artifact-builder';
import { publicationError, unwrapPublicationPersistenceResult } from './publication-error';
import {
  classifyPublicationFailure,
  type ClassifiedPublicationFailure,
  type PublicationExecutionPhase,
} from './errors';
import {
  putImmutablePrivatePublicationObject,
  putImmutablePublicationObject,
  readVerifiedPublicationSource,
} from './object-storage';
import {
  completePublicationObjectInventory,
  planPublicationBuild,
  type PublicationIdGenerator,
} from './planner';
import type {
  PublicationFence,
  PublicationPersistenceResult,
  VerifiedPublicationEnvelope,
  WorkshopPublicationPersistence,
  WorkshopPublicationTransactionRunner,
} from './persistence';
import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import * as Effect from 'effect/Effect';
import { runServerEffect } from '@daoyuan/monitoring/effect';
import { awaitPort, withLent } from '@daoyuan/effect-kit/ports';
import {
  verifyPublicationBuildIdentities,
  publicationCanonicalIdentity,
} from './canonical';

const PUBLICATION_CACHE_CONTROL_MAX_AGE = 365 * 24 * 60 * 60;

type PublicationCryptoMaterial = Readonly<{
  manifestSigner: DymodManifestSigner;
  signatureVerifier: DymodManifestSignatureVerifier;
}>;

type PublicationCryptoPort = Readonly<{
  resolve(buildPlan: FrozenPublicationPlan): PublicationCryptoMaterial;
}>;

/** Verifies normalized image bytes against their frozen metadata; the platform binds it. */
export type PublicationImageVerifier = (
  bytes: Uint8Array,
  expected: NormalizedPrivateImageMetadataV1,
) => Promise<void>;

type CreateWorkshopPublicationStepServiceOptions<Transaction> = Readonly<{
  persistence: WorkshopPublicationPersistence<Transaction>;
  runTransaction: WorkshopPublicationTransactionRunner<Transaction>;
  blobPlatform: WorkshopBlobPlatformPort;
  crypto: PublicationCryptoPort;
  verifyImage: PublicationImageVerifier;
  generateId?: PublicationIdGenerator;
}>;

function encodePublicationBuildWithVerifiedPlan(
  data: PublicationBuildData,
  buildPlanEnvelope: unknown,
): VerifiedPublicationEnvelope<PublicationBuildData> {
  const envelope = Object.freeze({
    schemaVersion: publicationBuildCodec.schemaVersion,
    data: Object.freeze({
      ...data,
      buildPlan: buildPlanEnvelope,
    }),
  });
  verifyPublicationBuildIdentities(envelope);
  const identity = publicationCanonicalIdentity(envelope);
  return Object.freeze({
    data,
    envelope,
    hash: identity.sha256,
  });
}

function phaseForWorkflow(
  phase: PublicationWorkflowOperationPhase,
): PublicationExecutionPhase {
  switch (phase) {
    case 'register_attempt': return 'claim';
    case 'publish_assets': return 'asset_copy';
    case 'prepare_registry_publication':
      return 'finalization';
    case 'build_artifact': return 'artifact_build';
  }
}

export function createWorkshopPublicationStepService<Transaction>(
  options: CreateWorkshopPublicationStepServiceOptions<Transaction>,
): WorkshopPublicationWorkflowStepService {
  const {
    persistence,
    runTransaction,
    blobPlatform,
    crypto,
    verifyImage,
    generateId = uuidV7,
  } = options;

  const assertCurrentAttempt = Effect.fn('publication.assert-current-attempt')(function* (fence: PublicationFence): Effect.fn.Return<void, unknown> {
    yield* runPersistenceOperation((transaction) => awaitPort(persistence.assertCurrentAttempt(transaction, fence)));
  });

  /** Runs `operation` in one transaction; a failed result rolls it back before it is raised. */
  function runPersistenceOperation<Value>(
    operation: (transaction: Transaction) => Effect.Effect<PublicationPersistenceResult<Value>, unknown>,
  ): Effect.Effect<Value, unknown> {
    return withLent(
      (use) => runTransaction(use),
      (transaction: Transaction) => operation(transaction).pipe(Effect.map(unwrapPublicationPersistenceResult)),
    );
  }

  const publishAssetObject = Effect.fn('publication.publish-asset-object')(function* (
    fence: PublicationFence,
    objectId: string,
  ): Effect.fn.Return<void, unknown> {
    const tasks = yield* runPersistenceOperation(
      (transaction) => awaitPort(persistence.listAssetTasks(transaction, fence, [objectId])),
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
    const source = yield* readVerifiedPublicationSource(sourceStore, {
      pathname: task.source.pathname,
      etag: task.source.etag,
      sha256: task.source.metadata.sha256,
      byteLength: task.source.metadata.byteLength,
      contentType: task.source.metadata.mimeType,
    });
    // The one full decode of these bytes. Planning proved the sealed ledger
    // object equals this source metadata field by field, and the destination
    // readback below must match these bytes' exact length and SHA-256.
    yield* awaitPort(verifyImage(source.bytes, task.source.metadata));
    yield* assertCurrentAttempt(fence);

    const url = publicationObjectUrl(task.ledger.publicOrigin, task.ledger.pathname);
    // The sealed inventory fixed the layout; the pathname must still be this
    // image's own release-keyed or package-shared object.
    if (!isReleaseAssetPathname(
      task.ledger.pathname,
      task.ledger.owner.packageRecordId,
      task.ledger.owner.version,
      task.ledger.object.sha256,
    )) {
      throw publicationError('PUBLICATION_OBJECT_IDENTITY_CONFLICT', {
        classification: 'object_verification',
        retryable: false,
      });
    }
    const destinationPathname = asServerOwnedPathname(task.ledger.pathname);
    const verified = yield* putImmutablePublicationObject({
      store: blobPlatform.publicStore,
      identity: {
        pathname: destinationPathname,
        sha256: task.ledger.object.sha256,
        byteLength: task.ledger.object.byteLength,
        contentType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
        url,
        downloadUrl: workshopPublicDownloadUrl(url),
      },
      body: source.bytes,
      cacheControlMaxAge: PUBLICATION_CACHE_CONTROL_MAX_AGE,
    });
    const destination = {
      store: 'public',
      url: verified.destination.url,
      downloadUrl: verified.destination.downloadUrl,
      etag: verified.destination.etag,
      contentType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
    } as const;
    yield* runPersistenceOperation(
      (transaction) => awaitPort(persistence.recordPublishedObject(transaction, {
        fence,
        objectId: task.ledger.objectId,
        destination,
      })),
    );
  });

  // Each step leaves Effect through the server bridge, which records whether
  // its failure was declared, so `classifyFailure` stops on a defect instead
  // of retrying it.
  const stepService = Object.freeze<WorkshopPublicationWorkflowStepService>({
    registerAndClaimAttempt(rawAddress) {
      return runServerEffect(Effect.gen(function* () {
        const address = publicationExecutionFenceSchemaV1.parse(rawAddress);
        return yield* runPersistenceOperation((transaction) => awaitPort(persistence.claimAttempt(transaction, address)));
      }));
    },

    listUnverifiedAssetObjectIds(rawFence) {
      return runServerEffect(Effect.gen(function* () {
        const fence = publicationExecutionFenceSchemaV1.parse(rawFence);
        // Images an earlier release of this package already stored are settled
        // here, in the same transaction, so they need no asset step at all.
        const objectIds = yield* runPersistenceOperation((transaction) => Effect.gen(function* () {
          const reused = yield* awaitPort(persistence.reuseVerifiedSharedAssets(transaction, fence));
          return reused.ok ? (yield* awaitPort(persistence.listUnverifiedAssetObjectIds(transaction, fence))) : reused;
        }));
        return { objectIds };
      }));
    },

    publishAsset(rawFence, rawObjectId) {
      return runServerEffect(Effect.gen(function* () {
        const fence = publicationExecutionFenceSchemaV1.parse(rawFence);
        const objectId = publicationObjectIdSchema.parse(rawObjectId);
        yield* publishAssetObject(fence, objectId);
        return { verifiedCount: 1 };
      }));
    },

    buildAndPublishArtifact(rawFence) {
      return runServerEffect(Effect.gen(function* () {
        const fence = publicationExecutionFenceSchemaV1.parse(rawFence);
        const existing = yield* runPersistenceOperation(
          (transaction) => awaitPort(persistence.readSealedBuild(transaction, fence)),
        );
        if (existing?.artifact.status === 'verified') {
          return {
            assetObjectCount: existing.assets.length,
            artifactSha256: existing.build.data.artifact.sha256,
            byteLength: existing.build.data.artifact.byteLength,
          };
        }
        const read = yield* runPersistenceOperation(
          (transaction) => awaitPort(persistence.readPlanning(transaction, fence)),
        );
        const planned = planPublicationBuild(read, generateId);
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
        }) satisfies DymodArchiveVerificationContextV1;
        const built = yield* buildPublicationArtifact({
          buildPlan: read.buildPlan,
          sealedBuild: existing?.build,
          submissionContent: read.submissionContent,
          entryContent: createEntryContentResolver({
            privateStore: blobPlatform.privateStore,
            packageRecordId: plan.sourceLineage.packageRecordId,
          }),
          trustedCatalog: read.trustedCatalog,
          assets: planned.assets.map(({ object, pathname }) => {
            if (object.kind !== 'asset') {
              throw publicationError('PUBLICATION_INPUT_INVALID', {
                classification: 'source_integrity',
                retryable: false,
              });
            }
            return {
              assetId: object.assetId,
              metadata: {
                normalizerVersion: object.normalizerVersion,
                blobId: object.blobId,
                sha256: object.sha256,
                mimeType: object.mimeType,
                width: object.width,
                height: object.height,
                byteLength: object.byteLength,
                blurDataURL: object.blurDataURL,
              },
              pathname,
            };
          }),
          verificationContext,
          signatureVerifier: signing.signatureVerifier,
          get manifestSigner() { return signing.manifestSigner; },
        });
        const inventory = completePublicationObjectInventory(read, planned, {
          sha256: built.artifactSha256,
          byteLength: built.artifactByteLength,
        });
        const sealed = yield* runPersistenceOperation(
          (transaction) => Effect.gen(function* () {
            const builtAt = yield* awaitPort(persistence.readStatementTimestamp(transaction));
            const artifact = inventory.objects.find(({ object }) => object.kind === 'artifact');
            if (!artifact) {
              return { ok: false, code: 'data_integrity' } as const;
            }
            const build = existing?.build ?? encodePublicationBuildWithVerifiedPlan(
              publicationBuildDataSchemaV6.parse({
                buildId: generateId(),
                releasePublicationId: plan.sourceLineage.releasePublicationId,
                buildPlan: read.buildPlan.envelope,
                buildPlanHash: read.buildPlan.hash,
                buildProfileHash: canonicalJsonSha256(plan.buildProfile),
                objectInventoryHash: inventory.objectInventoryHash,
                artifactObjectId: artifact.objectId,
                assetObjectIds: planned.assets.map(({ objectId }) => objectId).sort(),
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
              read.buildPlan.envelope,
            );
            return yield* awaitPort(persistence.sealBuild(transaction, {
              fence,
              build,
              objectInventoryHash: inventory.objectInventoryHash,
              objects: inventory.objects,
            }));
          }),
        );
        if (
          sealed.build.data.artifact.sha256 !== built.artifactSha256
          || sealed.build.data.artifact.byteLength !== built.artifactByteLength
          || sealed.build.data.signedManifest.sha256 !== built.manifestSha256
          || sealed.build.data.signedManifest.byteLength !== built.manifestByteLength
        ) {
          throw publicationError('PUBLICATION_OBJECT_IDENTITY_CONFLICT', {
            classification: 'artifact_build',
            retryable: false,
          });
        }
        yield* assertCurrentAttempt(fence);
        const artifactPathname = buildReleaseArtifactBlobPathname({
          packageRecordId: sealed.artifact.owner.packageRecordId,
          version: sealed.artifact.owner.version,
        });
        if (artifactPathname !== sealed.artifact.pathname) {
          throw publicationError('PUBLICATION_OBJECT_IDENTITY_CONFLICT', {
            classification: 'object_verification',
            retryable: false,
          });
        }
        if (sealed.artifact.status !== 'verified') {
          const verified = yield* putImmutablePrivatePublicationObject({
            store: blobPlatform.privateStore,
            identity: {
              pathname: artifactPathname,
              sha256: built.artifactSha256,
              byteLength: built.artifactByteLength,
              contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
            },
            body: built.sharedArtifactBody,
            cacheControlMaxAge: PUBLICATION_CACHE_CONTROL_MAX_AGE,
          });
          const destination = {
            store: 'private',
            url: verified.destination.url,
            etag: verified.destination.etag,
            contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
          } as const;
          yield* runPersistenceOperation(
            (transaction) => awaitPort(persistence.recordPublishedObject(transaction, {
              fence,
              objectId: sealed.artifact.objectId,
              destination,
            })),
          );
        }
        return {
          assetObjectCount: sealed.assets.length,
          artifactSha256: built.artifactSha256,
          byteLength: built.artifactByteLength,
        };
      }));
    },

    classifyFailure(phase, error): ClassifiedPublicationFailure {
      return classifyPublicationFailure(phaseForWorkflow(phase), error);
    },

    recordExecutionFailure(record) {
      return runServerEffect(Effect.gen(function* () {
        const parsed = publicationWorkflowFailureRecordSchema.parse(record);
        yield* runPersistenceOperation(
          (transaction) => awaitPort(persistence.recordFailure(transaction, {
            releasePublicationId: parsed.address.releasePublicationId,
            attemptId: parsed.address.attemptId,
            attemptStatus: parsed.phase === 'register_attempt' ? 'pending' : 'running',
            failure: parsed.failure,
          })),
        );
      }));
    },
  });

  return stepService;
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
        get manifestSigner() {
          return createEd25519DymodManifestSigner(
            input.signingKeys.requireSigningKey(buildPlan.keyId),
          );
        },
        signatureVerifier: createEd25519DymodManifestVerifier(input.trustedPublicKeys),
      });
    },
  });
}
