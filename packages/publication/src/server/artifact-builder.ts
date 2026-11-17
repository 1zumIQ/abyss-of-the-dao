import 'server-only';

import type { EntryContentResolver } from '@daoyuan/domain/entry-content/resource';
import { materializeSubmissionContent } from '@daoyuan/domain/submission/materialize';
import {
  verifyLegacyEntryContentRecord,
} from '@daoyuan/domain/submission/legacy-entry-content-storage';

import { createHash, timingSafeEqual } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';

import {
  sameNormalizedPrivateImageMetadata,
  type NormalizedPrivateImageMetadataV1,
} from '@daoyuan/domain/assets';
import { buildDymodArchive, rebuildSignedDymodArchive, decodeDymodArchiveVerificationContext, type DymodArchiveVerificationContextV1, type DymodManifestSignatureVerifier } from '@daoyuan/rules/dymod-archive';
import { requireSignedCompiledDymodContent, compileDymodContent } from '@daoyuan/domain/dymod/compiler';
import type { DymodManifestSigner } from '@daoyuan/domain/dymod/signing';
import {
  dymodManifestCodec,
} from '@daoyuan/domain/dymod/manifest-codec';
import {
  type DymodManifestWire,
} from '@daoyuan/domain/dymod/manifest-wire';
import {
  trustedCatalogSnapshotCodec,
  type TrustedCatalogSnapshotDataV2,
} from '@daoyuan/domain/resolution/contracts';
import {
  type StoredSubmissionContentData,
} from '@daoyuan/domain/submission/content';

import {
  publicationImagePathnameVersion,
  type FrozenPublicationPlan,
} from '@daoyuan/publication/domain/build-plan';
import {
  publicationObjectUrl,
  releaseAssetPathname,
} from '@daoyuan/publication/domain/shared';
import {
  type PublicationBuildData,
} from '@daoyuan/publication/domain';
import {
  publicationCanonicalIdentity,
} from './canonical';
import type {
  VerifiedPublicationEnvelope,
  VerifiedSizedPublicationEnvelope,
} from './persistence';
export { PublicationArtifactInputError } from './artifact-input-error';
import { PublicationArtifactInputError } from './artifact-input-error';

const utf8Encoder = new TextEncoder();

type PlannedPublicationAsset = Readonly<{
  assetId: string;
  metadata: NormalizedPrivateImageMetadataV1;
  pathname: string;
}>;

type BuildPublicationArtifactInput = Readonly<{
  buildPlan: VerifiedPublicationEnvelope<FrozenPublicationPlan>;
  sealedBuild?: VerifiedPublicationEnvelope<PublicationBuildData>;
  submissionContent: VerifiedSizedPublicationEnvelope<StoredSubmissionContentData>;
  /** Reads the submission's Regex/script resources for compilation. */
  entryContent: EntryContentResolver;
  trustedCatalog: TrustedCatalogSnapshotDataV2;
  assets: readonly PlannedPublicationAsset[];
  verificationContext: DymodArchiveVerificationContextV1;
  manifestSigner: DymodManifestSigner;
  signatureVerifier: DymodManifestSignatureVerifier;
  signal?: AbortSignal;
}>;

type BuiltPublicationArtifact = Readonly<{
  artifactSha256: string;
  artifactByteLength: number;
  manifest: DymodManifestWire;
  manifestSha256: string;
  manifestByteLength: number;
  get artifactBytes(): Uint8Array;
  /** The artifact's own bytes as an upload body, which must not be changed. */
  sharedArtifactBody: Buffer;
}>;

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

function matchesSourceMetadata(
  content: StoredSubmissionContentData,
  assetId: string,
  metadata: NormalizedPrivateImageMetadataV1,
): boolean {
  const source = content.assets[assetId]?.source;
  return source !== undefined
    && sameNormalizedPrivateImageMetadata(metadata, source);
}

function requireFrozenInputs(input: BuildPublicationArtifactInput): Readonly<{
  buildPlan: FrozenPublicationPlan;
  submissionContent: StoredSubmissionContentData;
  trustedCatalog: TrustedCatalogSnapshotDataV2;
  assets: readonly PlannedPublicationAsset[];
  verificationContext: DymodArchiveVerificationContextV1;
}> {
  try {
    // readPlanning verified both original persisted identities and decoded
    // these values. Keep the original submission envelope below for deferred
    // legacy-body reconstruction, but reuse its validated domain projection.
    const buildPlan = input.buildPlan.data;
    const submissionContent = input.submissionContent.data;
    // readPlanning supplies this from the decoded approval catalog. The schema
    // and identity checks below already bind it to the persisted plan; parsing
    // it again here would clone and traverse the full catalog on every build.
    const trustedCatalog = input.trustedCatalog;
    const verificationContext = decodeDymodArchiveVerificationContext(
      input.verificationContext,
    );
    // The caller's planner builds this typed list from the validated planning
    // read. Checks below verify its binding to the frozen submission without
    // cloning each asset record through Zod.
    const assets = input.assets;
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
      if (
        asset === undefined
        || !matchesSourceMetadata(submissionContent, assetId, asset.metadata)
        || asset.pathname !== releaseAssetPathname(
          publicationImagePathnameVersion(buildPlan.buildProfile),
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
      assets,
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
  const verifiedPublicBlobs = frozen.assets.map(({ metadata, pathname }) => ({
    blobId: metadata.blobId,
    url: publicationObjectUrl(frozen.buildPlan.publicOrigin, pathname),
    sha256: metadata.sha256,
    mimeType: metadata.mimeType,
    width: metadata.width,
    height: metadata.height,
    byteLength: metadata.byteLength,
  }));
  // readSealedBuild verified the persisted envelope, nested identities, and
  // signed manifest before handing this same-process value to the builder.
  const sealed = input.sealedBuild?.data;
  if (sealed !== undefined && sealed.buildPlanHash !== input.buildPlan.hash) {
    throw new PublicationArtifactInputError();
  }
  if (!await verifyLegacyEntryContentRecord(
    input.submissionContent.envelope,
    { sha256: input.submissionContent.hash, payloadBytes: input.submissionContent.payloadBytes },
    input.entryContent,
    publicationCanonicalIdentity,
  )) {
    throw new PublicationArtifactInputError();
  }
  // Compilation reads complete native entries; the frozen content holds
  // references to the objects validation and review read.
  const compilerInput = {
    submissionContent: await materializeSubmissionContent(frozen.submissionContent, input.entryContent),
    verifiedPublicBlobs,
  };
  const profile = frozen.buildPlan.buildProfile.contentCompiler;
  // Profile v1 followed its frozen source envelope and profile v2 has one
  // output; profiles v3 and v4 emit their lowest representable Manifest.
  const manifestVersion = profile.schemaVersion === 1
    ? z.object({ schemaVersion: z.union([z.literal(1), z.literal(2)]) })
      .parse(input.submissionContent.envelope).schemaVersion
    : profile.schemaVersion === 2 ? 2 : undefined;
  // Archive assembly needs only the file bytes, not the compiled entry objects.
  const { manifestVersion: compiledManifestVersion, manifestPayloadSource, files } = sealed === undefined
    ? compileDymodContent(compilerInput, { profile, manifestVersion })
    : requireSignedCompiledDymodContent(compilerInput, profile, sealed.signedManifest.manifest);
  const verificationOptions = {
    expectedSigningKeyId: frozen.buildPlan.keyId,
    signatureVerifier: input.signatureVerifier,
    verificationContext: frozen.verificationContext,
    signal: input.signal,
    filesOwned: true,
  };
  const built = sealed === undefined
    ? await buildDymodArchive(
      { manifestVersion: compiledManifestVersion, manifestPayloadSource, files },
      { ...verificationOptions, manifestSigner: input.manifestSigner },
    )
    : await rebuildSignedDymodArchive({ manifest: sealed.signedManifest.manifest, files }, verificationOptions);
  const artifactBytes = built.sharedArtifactBytes;
  const manifestBytes = utf8Encoder.encode(
    requireCanonicalJson(dymodManifestCodec.decodeWire(built.manifest)),
  );
  if (!sameHash(sha256(artifactBytes), built.artifactSha256)
    || (sealed !== undefined && (sealed.artifact.sha256 !== built.artifactSha256
      || sealed.artifact.byteLength !== artifactBytes.byteLength
      || sealed.signedManifest.sha256 !== sha256(manifestBytes)
      || sealed.signedManifest.byteLength !== manifestBytes.byteLength))) {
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
    sharedArtifactBody: Buffer.from(
      artifactBytes.buffer,
      artifactBytes.byteOffset,
      artifactBytes.byteLength,
    ),
  });
}
