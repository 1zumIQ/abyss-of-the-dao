import 'server-only';

import type { PackageListCursorPositionV1 } from '@/modules/registry/domain';

export type WorkshopRegistryPackageType = 'dlc' | 'mod';

export type WorkshopRegistryPublisherRead = Readonly<{
  publisherId: string;
  currentDisplayName: string;
}>;

export type WorkshopRegistryVisiblePackageRead = Readonly<{
  packageRecordId: string;
  packageId: string | null;
  type: WorkshopRegistryPackageType;
  publisher: WorkshopRegistryPublisherRead | null;
}>;

export type WorkshopRegistryReleaseSummaryRead = Readonly<{
  releaseId: string;
  packageRecordId: string;
  packageId: string;
  version: string;
  displayName: string;
  summary: string;
  publishedAt: string;
}>;

export type WorkshopRegistryPackageReleaseSummaryRead =
  WorkshopRegistryReleaseSummaryRead & Readonly<{
    type: WorkshopRegistryPackageType;
    publisher: WorkshopRegistryPublisherRead | null;
  }>;

export type WorkshopRegistryReleaseRelationRead = Readonly<{
  relationKind: 'dependency' | 'conflict';
  targetId: string;
  versionRange: string;
}>;

export type WorkshopRegistryReleaseEntryRead = Readonly<{
  entryId: string;
  kind: 'worldbook' | 'character' | 'regex';
  ordinal: number;
  defaultEnabled: boolean;
}>;

export type WorkshopRegistryReleaseAssetRead = Readonly<{
  assetId: string;
  label: string;
  virtualPath: string;
  blobId: string;
  sha256: string;
  mimeType: string;
  width: number;
  height: number;
  byteLength: number;
  url: string;
}>;

export type WorkshopRegistryReleaseCoreRead =
  WorkshopRegistryReleaseSummaryRead & Readonly<{
    snapshotEnvelope: unknown;
    snapshotEnvelopeHash: string | null;
    snapshotSourceSubmissionId: string | null;
    snapshotSourceContentHash: string | null;
    releaseSubmissionId: string;
    releasePublicationId: string;
    releaseContentHash: string;
    releaseAuthoringSnapshotHash: string;
    environment: 'preview' | 'production';
    buildEnvelope: unknown;
    buildHash: string;
    signingKeyId: string;
    artifactStore: 'public' | 'private';
    artifactStoreIdentity: string;
    artifactPathname: string;
    artifactUrl: string;
    artifactDownloadUrl: string | null;
    artifactSha256: string;
    artifactByteLength: number;
    artifactContentType: string;
  }>;

export type WorkshopRegistryExactReleaseRead = Readonly<{
  release: WorkshopRegistryReleaseCoreRead;
  relations: readonly WorkshopRegistryReleaseRelationRead[];
  entries: readonly WorkshopRegistryReleaseEntryRead[];
  assets: readonly WorkshopRegistryReleaseAssetRead[];
}>;

export type WorkshopRegistryArtifactRead = Readonly<{
  packageRecordId: string;
  packageId: string;
  version: string;
  buildEnvelope: unknown;
  buildHash: string;
  signingKeyId: string;
  store: 'public' | 'private';
  storeIdentity: string;
  pathname: string;
  url: string;
  downloadUrl: string | null;
  sha256: string;
  byteLength: number;
  contentType: string;
}>;

export type WorkshopRegistryListReadInput = Readonly<{
  query: string | null;
  type: 'all' | WorkshopRegistryPackageType;
  publisherId: string | null;
  after: PackageListCursorPositionV1 | null;
  limit: number;
}>;

export type WorkshopRegistryTargetSearchReadInput = Readonly<{
  query: string;
  afterTargetId: string | null;
  limit: number;
  versionLimit: number;
}>;

export type WorkshopRegistryTargetPackageRead = Readonly<{
  packageRecordId: string;
  packageId: string;
  type: WorkshopRegistryPackageType;
  publisher: WorkshopRegistryPublisherRead | null;
  releases: readonly WorkshopRegistryReleaseSummaryRead[];
}>;

export type WorkshopRegistryTargetDependencyNodeRead = Readonly<{
  packageId: string;
  type: WorkshopRegistryPackageType;
  version: string;
  dependencies: Readonly<Record<string, string>>;
}>;

export type WorkshopRegistryPersistence<Transaction> = Readonly<{
  listLatestReleases: (
    transaction: Transaction,
    input: WorkshopRegistryListReadInput,
  ) => Promise<readonly WorkshopRegistryPackageReleaseSummaryRead[]>;
  readVisiblePackage: (
    transaction: Transaction,
    packageId: string,
  ) => Promise<WorkshopRegistryVisiblePackageRead | null>;
  readReleaseSummaries: (
    transaction: Transaction,
    packageRecordId: string,
    limit: number,
  ) => Promise<readonly WorkshopRegistryReleaseSummaryRead[]>;
  readExactRelease: (
    transaction: Transaction,
    packageRecordId: string,
    version: string,
  ) => Promise<WorkshopRegistryExactReleaseRead | null>;
  readPublicPublisher: (
    transaction: Transaction,
    publisherId: string,
  ) => Promise<WorkshopRegistryPublisherRead | null>;
  /** Complete release catalog for trusted non-browser relation validation. */
  readTargetReleases: (
    transaction: Transaction,
    limit: number,
  ) => Promise<readonly WorkshopRegistryPackageReleaseSummaryRead[]>;
  searchTargetPackages: (
    transaction: Transaction,
    input: WorkshopRegistryTargetSearchReadInput,
  ) => Promise<readonly WorkshopRegistryTargetPackageRead[]>;
  readLatestTargetDependencyNodes: (
    transaction: Transaction,
    packageIds: readonly string[],
  ) => Promise<readonly WorkshopRegistryTargetDependencyNodeRead[]>;
  readArtifact: (
    transaction: Transaction,
    packageRecordId: string,
    version: string,
  ) => Promise<WorkshopRegistryArtifactRead | null>;
}>;
