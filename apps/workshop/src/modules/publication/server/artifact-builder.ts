import 'server-only';

import { createHash, timingSafeEqual } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';

import {
  normalizedPrivateImageMetadataSchemaV1,
  type NormalizedPrivateImageMetadataV1,
} from '@/modules/assets/domain';
import { assetIdSchema } from '@/modules/content/domain';
import {
  buildDymodArchive,
  compileDymodContent,
  decodeDymodArchiveVerificationContext,
  type DymodArchiveVerificationContext,
  type DymodArchiveVerificationContextV2,
  type DymodManifestSignatureVerifier,
  type DymodManifestSigner,
} from '@/modules/dymod/server';
import {
  dymodManifestCodec,
  type DymodManifestV1,
} from '@/modules/dymod/domain';
import {
  decodeTrustedCatalogSnapshotData,
  trustedCatalogSnapshotCodec,
  type TrustedCatalogSnapshotDataV1,
  type TrustedCatalogSnapshotDataV2,
} from '@/modules/resolution/domain';
import {
  submissionContentCodec,
  type SubmissionContentDataV1,
} from '@/modules/validation/domain';

import {
  publicationEtagSchema,
  publicationObjectDownloadUrlSchema,
  publicationObjectPathnameSchema,
  publicationObjectUrlSchema,
  requireExecutablePublicationBuildPlan,
  releaseAssetPathname,
  type FrozenPublicationPlanV2,
} from '@/modules/publication/domain';
import {
  decodePersistedPublicationBuildPlan,
  publicationCanonicalIdentity,
} from './canonical';
import type {
  VerifiedPublicationEnvelope,
  VerifiedSizedPublicationEnvelope,
} from './persistence';

const utf8Encoder = new TextEncoder();

export const verifiedPublicationAssetSchemaV1 = z.strictObject({
  assetId: assetIdSchema,
  metadata: normalizedPrivateImageMetadataSchemaV1,
  destination: z.strictObject({
    pathname: publicationObjectPathnameSchema,
    url: publicationObjectUrlSchema,
    downloadUrl: publicationObjectDownloadUrlSchema,
    etag: publicationEtagSchema,
    contentType: z.literal('image/webp'),
    byteLength: normalizedPrivateImageMetadataSchemaV1.shape.byteLength,
  }),
}).superRefine((asset, context) => {
  if (asset.destination.byteLength !== asset.metadata.byteLength) {
    context.addIssue({
      code: 'custom',
      path: ['destination', 'byteLength'],
      message: 'Verified destination size must match its normalized image identity',
    });
  }
});

export type VerifiedPublicationAssetV1 = z.infer<
  typeof verifiedPublicationAssetSchemaV1
>;

export type BuildPublicationArtifactInput = Readonly<{
  buildPlan: VerifiedPublicationEnvelope<FrozenPublicationPlanV2>;
  submissionContent: VerifiedSizedPublicationEnvelope<SubmissionContentDataV1>;
  trustedCatalog: TrustedCatalogSnapshotDataV1 | TrustedCatalogSnapshotDataV2;
  assets: readonly VerifiedPublicationAssetV1[];
  verificationContext: DymodArchiveVerificationContext;
  manifestSigner: DymodManifestSigner;
  signatureVerifier: DymodManifestSignatureVerifier;
  signal?: AbortSignal;
}>;

export type BuiltPublicationArtifact = Readonly<{
  artifactSha256: string;
  artifactByteLength: number;
  manifest: DymodManifestV1;
  manifestSha256: string;
  manifestByteLength: number;
  get artifactBytes(): Uint8Array;
}>;

export class PublicationArtifactInputError extends Error {
  readonly code = 'PUBLICATION_ARTIFACT_INPUT_INVALID';

  constructor(options?: ErrorOptions) {
    super('Frozen publication artifact inputs are inconsistent', options);
    this.name = 'PublicationArtifactInputError';
  }
}

function sha256(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function sameHash(left: string, right: string): boolean {
  try {
    return timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
  } catch {
    return false;
  }
}

function sourceMetadata(
  content: SubmissionContentDataV1,
  assetId: string,
): NormalizedPrivateImageMetadataV1 | null {
  const source = content.assets[assetId]?.source;
  if (source === undefined) return null;
  return normalizedPrivateImageMetadataSchemaV1.parse({
    normalizerVersion: source.normalizerVersion,
    blobId: source.blobId,
    sha256: source.sha256,
    mimeType: source.mimeType,
    width: source.width,
    height: source.height,
    byteLength: source.byteLength,
  });
}

function requireFrozenInputs(input: BuildPublicationArtifactInput): Readonly<{
  buildPlan: FrozenPublicationPlanV2;
  submissionContent: SubmissionContentDataV1;
  trustedCatalog: TrustedCatalogSnapshotDataV2;
  assets: readonly VerifiedPublicationAssetV1[];
  verificationContext: DymodArchiveVerificationContextV2;
}> {
  try {
    const buildPlan = requireExecutablePublicationBuildPlan(
      decodePersistedPublicationBuildPlan(
        input.buildPlan.envelope,
        input.buildPlan.hash,
      ).data,
    );
    const contentIdentity = publicationCanonicalIdentity(
      input.submissionContent.envelope,
    );
    if (
      contentIdentity.sha256 !== input.submissionContent.hash
      || contentIdentity.payloadBytes !== input.submissionContent.payloadBytes
    ) {
      throw new PublicationArtifactInputError();
    }
    const submissionContent = submissionContentCodec.decode(
      input.submissionContent.envelope,
    ).data;
    const trustedCatalog = decodeTrustedCatalogSnapshotData(input.trustedCatalog);
    const verificationContext = decodeDymodArchiveVerificationContext(
      input.verificationContext,
    );
    const assets = z.array(verifiedPublicationAssetSchemaV1).parse(input.assets);
    const lineage = buildPlan.sourceLineage;
    const approvalCatalog = trustedCatalogSnapshotCodec.decode(
      buildPlan.approvalCatalog,
    ).data;
    if (
      lineage.packageId !== submissionContent.package.id
      || lineage.version !== submissionContent.package.version
      || verificationContext.packageRecordId !== lineage.packageRecordId
      || verificationContext.publicBlobOrigin !== buildPlan.publicOrigin
      || requireCanonicalJson(verificationContext.expectedPackage)
        !== requireCanonicalJson(submissionContent.package)
      || input.submissionContent.hash !== lineage.contentHash
      || requireCanonicalJson(trustedCatalog) !== requireCanonicalJson(approvalCatalog)
      || requireCanonicalJson(verificationContext.trustedCatalog)
        !== requireCanonicalJson(trustedCatalog)
    ) {
      throw new PublicationArtifactInputError();
    }

    const contentAssetIds = Object.keys(submissionContent.assets);
    const assetById = new Map(assets.map((asset) => [asset.assetId, asset]));
    if (
      assets.length !== contentAssetIds.length
      || assetById.size !== assets.length
      || contentAssetIds.some((assetId) => !assetById.has(assetId))
    ) {
      throw new PublicationArtifactInputError();
    }
    for (const assetId of contentAssetIds) {
      const asset = assetById.get(assetId);
      const expectedMetadata = sourceMetadata(submissionContent, assetId);
      if (
        asset === undefined
        || expectedMetadata === null
        || requireCanonicalJson(asset.metadata) !== requireCanonicalJson(expectedMetadata)
        || asset.destination.pathname !== releaseAssetPathname(
          lineage.packageRecordId,
          lineage.version,
          asset.metadata.sha256,
        )
      ) {
        throw new PublicationArtifactInputError();
      }
    }
    return Object.freeze({
      buildPlan,
      submissionContent,
      trustedCatalog,
      assets: Object.freeze(assets),
      verificationContext,
    });
  } catch (error) {
    if (error instanceof PublicationArtifactInputError) throw error;
    throw new PublicationArtifactInputError({ cause: error });
  }
}

/** Builds and hostile-reader verifies the exact artifact bytes before upload. */
export async function buildPublicationArtifact(
  input: BuildPublicationArtifactInput,
): Promise<BuiltPublicationArtifact> {
  const frozen = requireFrozenInputs(input);
  const verifiedPublicBlobs = frozen.assets.map(({ metadata, destination }) => ({
    blobId: metadata.blobId,
    url: destination.url,
    sha256: metadata.sha256,
    mimeType: metadata.mimeType,
    width: metadata.width,
    height: metadata.height,
    byteLength: metadata.byteLength,
  }));
  const compiled = compileDymodContent({
    submissionContent: frozen.submissionContent,
    verifiedPublicBlobs,
  }, {
    profile: frozen.buildPlan.buildProfile.contentCompiler,
  });
  const built = await buildDymodArchive(compiled, {
    expectedSigningKeyId: frozen.buildPlan.keyId,
    manifestSigner: input.manifestSigner,
    signatureVerifier: input.signatureVerifier,
    verificationContext: frozen.verificationContext,
    signal: input.signal,
  });
  const artifactBytes = Uint8Array.from(built.artifactBytes);
  const manifestBytes = utf8Encoder.encode(
    dymodManifestCodec.encodeCanonicalJson(built.manifest),
  );
  if (!sameHash(sha256(artifactBytes), built.artifactSha256)) {
    throw new PublicationArtifactInputError();
  }
  return Object.freeze({
    artifactSha256: built.artifactSha256,
    artifactByteLength: artifactBytes.byteLength,
    manifest: built.manifest,
    manifestSha256: sha256(manifestBytes),
    manifestByteLength: manifestBytes.byteLength,
    get artifactBytes() {
      return Uint8Array.from(artifactBytes);
    },
  });
}
