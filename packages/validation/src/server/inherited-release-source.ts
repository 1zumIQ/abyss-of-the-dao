import 'server-only';

import {
  isWorkshopEntryResourceReference,
  type WorkshopEntryResourceReference,
} from '@daoyuan/domain/entry-content/resource';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { frozenRecordHashMatches } from '@daoyuan/domain/submission/legacy-entry-content-storage';

import type { DraftAssetV1 } from '@daoyuan/domain/mod-content/draft';
import type {
  StoredSubmissionContentData,
} from '@daoyuan/domain/submission/content';
import type {
  ValidationAssetSourceV1,
} from '@daoyuan/domain/submission/validation-snapshot';

import { sha256CanonicalJson } from './canonical';

type ValidationBaseReleaseRow = Readonly<{
  releaseId: string;
  submissionId: string;
  packageRecordId: string;
  packageId: string;
  version: string;
  environment: 'preview' | 'production';
  contentHash: string;
  authoringSnapshotHash: string;
}>;

type ValidationBaseReleaseSnapshotRow = Readonly<{
  releaseId: string;
  packageRecordId: string;
  sourceSubmissionId: string;
  sourceContentHash: string;
  snapshotEnvelope: unknown;
  snapshotHash: string;
}>;

type ValidationBaseReleaseAssetRow = Readonly<{
  assetId: string;
  label: string;
  virtualPath: string;
  blobId: string;
  sha256: string;
  normalizerVersion: string;
  mimeType: string;
  width: number;
  height: number;
  byteLength: number;
  blurDataURL: string;
}>;

export type InheritedReleaseValidationProjection = Readonly<{
  baseRelease: Readonly<{
    releaseId: string;
    version: string;
  }>;
  assetSources: Readonly<Record<string, ValidationAssetSourceV1>>;
}>;

type ValidationReleaseAuthoringSnapshot = Readonly<{
  releaseId: string;
  packageRecordId: string;
  packageId: string;
  version: string;
  sourceSubmissionId: string;
  sourceContentHash: string;
  environment: 'preview' | 'production';
  content: Readonly<{
    schemaVersion: 4;
    data: StoredSubmissionContentData;
  }>;
}>;

/**
 * Publication owns the persisted snapshot codec. Validation consumes only this
 * decoding port so its database adapter never reaches into publication.
 */
export interface ValidationReleaseAuthoringSnapshotDecoder {
  decode(persisted: unknown): ValidationReleaseAuthoringSnapshot;
}

function sameReleasedAsset(
  assetId: string,
  release: ValidationBaseReleaseRow,
  snapshotAsset: StoredSubmissionContentData['assets'][string],
  row: ValidationBaseReleaseAssetRow,
): boolean {
  const source = snapshotAsset.source;
  return source.kind === 'inherited_release'
    && source.environment === release.environment
    && source.releaseId === release.releaseId
    && source.assetId === assetId
    && source.blobId === row.blobId
    && source.sha256 === row.sha256
    && source.normalizerVersion === row.normalizerVersion
    && source.mimeType === row.mimeType
    && source.width === row.width
    && source.height === row.height
    && source.byteLength === row.byteLength
    && source.blurDataURL === row.blurDataURL
    && snapshotAsset.label === row.label
    && snapshotAsset.path === row.virtualPath
    && snapshotAsset.blobId === row.blobId;
}

/**
 * Freezes public inherited bytes for validation without trusting the mutable
 * Draft or a denormalized release row in isolation. The immutable outer
 * authoring snapshot and relational PackageRelease asset facts must describe
 * exactly the same release before any evidence is projected.
 */
export function projectInheritedReleaseValidationSources(input: Readonly<{
  packageRecordId: string;
  packageId: string;
  packageType: WorkshopPackageType;
  blobEnvironment: 'preview' | 'production';
  draftAssets: Readonly<Record<string, DraftAssetV1>>;
  /** Draft entries; inherited Regex/script resources must be retained by the base release. */
  draftEntries: Readonly<Record<string, Readonly<{ type: string }>>>;
  release: ValidationBaseReleaseRow;
  snapshot: ValidationBaseReleaseSnapshotRow;
  releaseAssets: readonly ValidationBaseReleaseAssetRow[];
  releaseAuthoringSnapshotDecoder: ValidationReleaseAuthoringSnapshotDecoder;
}>): InheritedReleaseValidationProjection | null {
  const {
    packageRecordId,
    packageId,
    packageType,
    blobEnvironment,
    draftAssets,
    draftEntries,
    release,
    snapshot,
    releaseAssets,
    releaseAuthoringSnapshotDecoder,
  } = input;

  try {
    if (
      release.packageRecordId !== packageRecordId
      || release.packageId !== packageId
      || release.environment !== blobEnvironment
      || snapshot.releaseId !== release.releaseId
      || snapshot.packageRecordId !== packageRecordId
      || snapshot.sourceSubmissionId !== release.submissionId
      || snapshot.sourceContentHash !== release.contentHash
      || snapshot.snapshotHash !== release.authoringSnapshotHash
      // A backfilled snapshot keeps its original hash; validation reads its
      // bodies through the resource references, which verify their bytes.
      || !frozenRecordHashMatches(
        snapshot.snapshotEnvelope,
        sha256CanonicalJson(snapshot.snapshotEnvelope).sha256,
        snapshot.snapshotHash,
      )
    ) {
      return null;
    }

    const decoded = releaseAuthoringSnapshotDecoder.decode(
      snapshot.snapshotEnvelope,
    );
    if (
      decoded.releaseId !== release.releaseId
      || decoded.packageRecordId !== packageRecordId
      || decoded.packageId !== packageId
      || decoded.version !== release.version
      || decoded.sourceSubmissionId !== release.submissionId
      || decoded.sourceContentHash !== release.contentHash
      || decoded.environment !== release.environment
      || decoded.content.data.package.id !== packageId
      || decoded.content.data.package.type !== packageType
      || decoded.content.data.package.version !== release.version
    ) {
      return null;
    }

    const releasedAssets = new Map<string, ValidationBaseReleaseAssetRow>();
    for (const row of releaseAssets) {
      const assetId = `asset_${row.assetId}`;
      if (releasedAssets.has(assetId)) return null;
      releasedAssets.set(assetId, row);
    }
    const snapshotAssets = decoded.content.data.assets;
    if (releasedAssets.size !== Object.keys(snapshotAssets).length) return null;

    const verifiedSources = new Map<string, ValidationAssetSourceV1>();
    for (const [assetId, snapshotAsset] of Object.entries(snapshotAssets)) {
      const row = releasedAssets.get(assetId);
      if (!row || !sameReleasedAsset(assetId, release, snapshotAsset, row)) {
        return null;
      }
      verifiedSources.set(assetId, snapshotAsset.source);
    }

    const inheritedSources: Record<string, ValidationAssetSourceV1> = {};
    for (const [assetId, draftAsset] of Object.entries(draftAssets)) {
      const source = draftAsset.source;
      if (source.kind !== 'inherited_release') continue;
      const verified = verifiedSources.get(assetId);
      if (
        !verified
        || verified.kind !== 'inherited_release'
        || source.releaseId !== release.releaseId
        || source.assetId !== assetId
        || source.blobId !== verified.blobId
        || draftAsset.blobId !== verified.blobId
      ) {
        return null;
      }
      inheritedSources[assetId] = verified;
    }

    const releasedEntryObjects = new Set(Object.values(decoded.content.data.entries).flatMap((entry) => (
      isWorkshopEntryResourceReference(entry)
        ? [`${entry.source.privateObjectId}:${entry.source.blobId}`]
        : []
    )));
    for (const entry of Object.values(draftEntries)) {
      if (!isWorkshopEntryResourceReference(entry)) continue;
      const { source } = entry as WorkshopEntryResourceReference;
      if (source.kind !== 'inherited_release') continue;
      if (
        source.releaseId !== release.releaseId
        || !releasedEntryObjects.has(`${source.privateObjectId}:${source.blobId}`)
      ) {
        return null;
      }
    }

    return Object.freeze({
      baseRelease: Object.freeze({
        releaseId: release.releaseId,
        version: release.version,
      }),
      assetSources: Object.freeze(inheritedSources),
    });
  } catch {
    return null;
  }
}
