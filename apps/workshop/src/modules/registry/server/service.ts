import 'server-only';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import type { PublishedCardManifestSnapshot } from '@daoyuan/catalog-data/workshop-card-manifests';
import semver from 'semver';
import { z } from 'zod';

import {
  packageVersionSchema,
  publisherIdSchema,
} from '@/modules/content/domain';
import { compileDymodContent } from '@/modules/dymod/server';
import {
  type PackageReleaseAuthoringSnapshotDataV1,
  type PublicationBuildDataV1,
} from '@/modules/publication/domain';
import {
  WorkshopRegistryError,
  MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS,
  MAX_REGISTRY_TARGET_AVAILABLE_VERSIONS,
  artifactDownloadResponseDataSchemaV1,
  decodeRegistryTargetsCursor,
  decodePackageListCursor,
  encodeRegistryTargetsCursor,
  encodePackageListCursor,
  packageListQueryCodec,
  packageListResponseDataSchemaV1,
  publicPackageDetailSchemaV1,
  publicPackageListItemSchemaV1,
  publicPublisherDetailSchemaV1,
  publicPublisherSummarySchemaV1,
  publicReleaseAssetsProjectionSchemaV1,
  publicReleaseAssetsSchemaV1,
  publicReleaseEntriesProjectionSchemaV1,
  publicReleaseEntriesSchemaV1,
  publicReleaseHistorySchemaV1,
  publicReleaseOverviewSchemaV1,
  publicReleaseRelationsProjectionSchemaV1,
  publicReleaseReadmeSchemaV1,
  publicReleaseReadmeSourceSchemaV1,
  publicReleaseSummarySchemaV1,
  publisherPackageListQueryCodec,
  registryArtifactDownloadApiPath,
  registryReleaseReadmeRawApiPath,
  registryTargetsQueryCodec,
  registryTargetsResponseDataSchemaV1,
  type ArtifactDownloadResponseDataV1,
  type PackageListQueryV1,
  type PackageListResponseDataV1,
  type PublisherPackageListQueryV1,
  type PublicPackageDetailV1,
  type PublicPublisherDetailV1,
  type PublicPublisherSummaryV1,
  type PublicReleaseAssetsV1,
  type PublicReleaseEntriesV1,
  type PublicReleaseHistoryV1,
  type PublicReleaseOverviewV1,
  type PublicReleaseReadmeV1,
  type PublicReleaseReadmeSourceV1,
  type PublicReleaseRelationsV1,
  type PublicReleaseSummaryV1,
  type RegistryTargetsQueryV1,
  type RegistryTargetsResponseDataV1,
} from '@/modules/registry/domain';
import {
  cardComponentIdSchemaV1,
  compareBinaryText,
  findSelectedDependencyPathToCore,
  packageIdSchemaV1,
  type SelectedResolutionNode,
} from '@/modules/resolution/domain';

import type {
  WorkshopRegistryArtifactRead,
  WorkshopRegistryExactReleaseRead,
  WorkshopRegistryPackageReleaseSummaryRead,
  WorkshopRegistryPersistence,
  WorkshopRegistryPublisherRead,
  WorkshopRegistryReleaseCoreRead,
  WorkshopRegistryReleaseSummaryRead,
  WorkshopRegistryTargetDependencyNodeRead,
  WorkshopRegistryTargetPackageRead,
  WorkshopRegistryVisiblePackageRead,
} from './persistence';
import { createPublicReleaseReadmePreview } from './readme-preview';

export { createPublicReleaseReadmePreview } from './readme-preview';

const utf8Decoder = new TextDecoder('utf-8', {
  fatal: true,
  ignoreBOM: true,
});

const immutableArtifactLocationSchema = z.url()
  .startsWith('https://')
  .max(2_048);

export const MAX_REGISTRY_RELEASE_HISTORY_ITEMS = 256;
export const MAX_REGISTRY_TARGET_DEPENDENCY_NODES = 1_024;

export type WorkshopRegistryEnvironment = 'preview' | 'production';

export type WorkshopRegistryArtifactRedirect = ArtifactDownloadResponseDataV1 & Readonly<{
  location: string;
}>;

export type WorkshopRegistryReadTransactionRunner<Transaction> = <Result>(
  operation: (transaction: Transaction) => Promise<Result>,
) => Promise<Result>;

export type WorkshopRegistryCardCatalogLoader = () => Promise<
  readonly PublishedCardManifestSnapshot[]
>;

export type WorkshopRegistryService = Readonly<{
  listPackages: (query: PackageListQueryV1) => Promise<PackageListResponseDataV1>;
  getLatestPackage: (
    input: Readonly<{ packageId: string }>,
  ) => Promise<PublicPackageDetailV1>;
  getLatestPackagePage: (
    input: Readonly<{ packageId: string }>,
  ) => Promise<Readonly<{
    detail: PublicPackageDetailV1;
    history: PublicReleaseHistoryV1;
  }>>;
  getReleaseHistory: (
    input: Readonly<{ packageId: string }>,
  ) => Promise<PublicReleaseHistoryV1>;
  getExactRelease: (
    input: Readonly<{ packageId: string; version: string }>,
  ) => Promise<PublicReleaseOverviewV1>;
  getReleaseReadme: (
    input: Readonly<{ packageId: string; version: string }>,
  ) => Promise<PublicReleaseReadmeV1>;
  getReleaseReadmeSource: (
    input: Readonly<{ packageId: string; version: string }>,
  ) => Promise<PublicReleaseReadmeSourceV1>;
  getReleaseEntries: (
    input: Readonly<{ packageId: string; version: string }>,
  ) => Promise<PublicReleaseEntriesV1>;
  getReleaseAssets: (
    input: Readonly<{ packageId: string; version: string }>,
  ) => Promise<PublicReleaseAssetsV1>;
  getReleaseRelations: (
    input: Readonly<{ packageId: string; version: string }>,
  ) => Promise<PublicReleaseRelationsV1>;
  getExactReleasePage: (
    input: Readonly<{ packageId: string; version: string }>,
  ) => Promise<Readonly<{
    package: Readonly<{
      packageId: string;
      type: 'dlc' | 'mod';
      publisher: PublicPublisherSummaryV1 | null;
      latestRelease: PublicReleaseSummaryV1;
    }>;
    release: PublicReleaseOverviewV1;
    history: PublicReleaseHistoryV1;
  }>>;
  getPublisher: (
    input: Readonly<{ publisherId: string }>,
  ) => Promise<PublicPublisherDetailV1>;
  listPublisherPackages: (
    publisherId: string,
    query: PublisherPackageListQueryV1,
  ) => Promise<PackageListResponseDataV1>;
  getPublisherPage: (
    publisherId: string,
    query: PublisherPackageListQueryV1,
  ) => Promise<Readonly<{
    publisher: PublicPublisherDetailV1;
    packages: PackageListResponseDataV1;
  }>>;
  listTargets: (
    query: RegistryTargetsQueryV1,
  ) => Promise<RegistryTargetsResponseDataV1>;
  getArtifactRedirect: (
    input: Readonly<{ packageId: string; version: string }>,
  ) => Promise<WorkshopRegistryArtifactRedirect>;
}>;

export type WorkshopRegistryServiceDependencies<Transaction> = Readonly<{
  persistence: WorkshopRegistryPersistence<Transaction>;
  runRead: WorkshopRegistryReadTransactionRunner<Transaction>;
  loadCardCatalog: WorkshopRegistryCardCatalogLoader;
  expectedEnvironment: WorkshopRegistryEnvironment;
  publicOrigin: string;
  publication: WorkshopRegistryPublicationReadPort;
}>;

/**
 * Publication owns its persisted codecs and immutable object identities.
 * Registry injects this narrow reader instead of importing Publication runtime
 * implementation, while retaining all Registry projection checks locally.
 */
export type WorkshopRegistryPublicationReadPort = Readonly<{
  decodeAuthoringSnapshot(
    persisted: unknown,
  ): PackageReleaseAuthoringSnapshotDataV1;
  decodeBuild(
    persisted: unknown,
    expectedHash: string,
  ): PublicationBuildDataV1;
  artifactContentType: string;
  privateStoreIdentityForEnvironment(
    environment: WorkshopRegistryEnvironment,
  ): string;
  publicStoreIdentityForEnvironment(
    environment: WorkshopRegistryEnvironment,
  ): string;
  releaseArtifactPathname(packageRecordId: string, version: string): string;
  objectUrl(publicOrigin: string, pathname: string): string;
  downloadUrlMatchesObjectUrl(url: string, downloadUrl: string): boolean;
}>;

function unavailable(error: unknown): WorkshopRegistryError {
  return new WorkshopRegistryError(
    'REGISTRY_UNAVAILABLE',
    'The Workshop registry is temporarily unavailable',
    { cause: error },
  );
}

async function protectRegistryRead<Result>(operation: () => Promise<Result>): Promise<Result> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof WorkshopRegistryError) throw error;
    throw unavailable(error);
  }
}

function notFound(
  code: 'PACKAGE_NOT_FOUND' | 'RELEASE_NOT_FOUND' | 'PUBLISHER_NOT_FOUND',
): WorkshopRegistryError {
  return new WorkshopRegistryError(code, code.replaceAll('_', ' ').toLowerCase());
}

function publicPublisher(
  publisher: WorkshopRegistryPublisherRead | null,
): PublicPublisherSummaryV1 | null {
  if (publisher === null) return null;
  return publicPublisherSummarySchemaV1.parse({
    publisherId: publisher.publisherId,
    currentDisplayName: publisher.currentDisplayName,
    // A Discord avatar hash is server-private and cannot form a public URL
    // without a dedicated public relay. V1 therefore exposes no inferred URL.
    currentAvatarUrl: null,
  });
}

function canonicalSha256(value: unknown): string {
  return createHash('sha256')
    .update(requireCanonicalJson(value), 'utf8')
    .digest('hex');
}

function decodeReleaseSnapshot(
  row: WorkshopRegistryReleaseCoreRead,
  publication: WorkshopRegistryPublicationReadPort,
) {
  if (
    row.snapshotEnvelopeHash === null
    || row.snapshotSourceSubmissionId === null
    || row.snapshotSourceContentHash === null
    || canonicalSha256(row.snapshotEnvelope) !== row.snapshotEnvelopeHash
    || row.snapshotEnvelopeHash !== row.releaseAuthoringSnapshotHash
  ) {
    throw new TypeError('Registry release snapshot hash is invalid');
  }
  const snapshot = publication.decodeAuthoringSnapshot(row.snapshotEnvelope);
  const content = snapshot.content.data;
  if (
    snapshot.releaseId !== row.releaseId
    || snapshot.packageRecordId !== row.packageRecordId
    || snapshot.packageId !== row.packageId
    || snapshot.version !== row.version
    || snapshot.sourceSubmissionId !== row.snapshotSourceSubmissionId
    || snapshot.sourceSubmissionId !== row.releaseSubmissionId
    || snapshot.sourceContentHash !== row.snapshotSourceContentHash
    || snapshot.sourceContentHash !== row.releaseContentHash
    || snapshot.environment !== row.environment
    || content.package.id !== row.packageId
    || content.package.version !== row.version
    || content.package.displayName !== row.displayName
    || content.summary !== row.summary
  ) {
    throw new TypeError('Registry release snapshot does not match its immutable identity');
  }
  return Object.freeze({ snapshot, content });
}

function projectReleaseSummary(
  row: WorkshopRegistryReleaseSummaryRead,
): PublicReleaseSummaryV1 {
  return publicReleaseSummarySchemaV1.parse({
    version: row.version,
    displayName: row.displayName,
    summary: row.summary,
    publishedAt: row.publishedAt,
  });
}

function projectListItem(row: WorkshopRegistryPackageReleaseSummaryRead) {
  return publicPackageListItemSchemaV1.parse({
    packageId: row.packageId,
    type: row.type,
    latestRelease: projectReleaseSummary(row),
    publisher: publicPublisher(row.publisher),
  });
}

function requireVisiblePackage(
  row: WorkshopRegistryVisiblePackageRead | null,
  requestedPackageId: string,
): WorkshopRegistryVisiblePackageRead & Readonly<{ packageId: string }> {
  if (row === null) throw notFound('PACKAGE_NOT_FOUND');
  const packageId = packageIdSchemaV1.parse(row.packageId);
  if (packageId !== requestedPackageId) {
    throw new TypeError('Registry persistence returned a different package identity');
  }
  if (
    (row.type === 'dlc' && row.publisher !== null)
    || (row.type === 'mod' && row.publisher === null)
  ) {
    throw new TypeError('Registry package publisher projection is inconsistent');
  }
  return { ...row, packageId };
}

function parsePackageId(value: string): string {
  const parsed = packageIdSchemaV1.safeParse(value);
  if (!parsed.success) throw notFound('PACKAGE_NOT_FOUND');
  return parsed.data;
}

function parseVersion(value: string): string {
  const parsed = packageVersionSchema.safeParse(value);
  if (!parsed.success) throw notFound('RELEASE_NOT_FOUND');
  return parsed.data;
}

function parsePublisherId(value: string): string {
  const parsed = publisherIdSchema.safeParse(value);
  if (!parsed.success) throw notFound('PUBLISHER_NOT_FOUND');
  return parsed.data;
}

function sortReleaseRows<Release extends WorkshopRegistryReleaseSummaryRead>(
  releases: readonly Release[],
): Release[] {
  return [...releases].sort((left, right) => {
    const byVersion = semver.rcompare(left.version, right.version);
    if (byVersion !== 0) return byVersion;
    return left.releaseId < right.releaseId ? -1 : left.releaseId > right.releaseId ? 1 : 0;
  });
}

function relationMaps(read: WorkshopRegistryExactReleaseRead) {
  const dependencies: Record<string, string> = {};
  const conflicts: Record<string, string> = {};
  for (const relation of read.relations) {
    const target = relation.relationKind === 'dependency' ? dependencies : conflicts;
    if (Object.hasOwn(target, relation.targetId)) {
      throw new TypeError('Registry release contains a duplicate relation');
    }
    target[relation.targetId] = relation.versionRange;
  }
  return Object.freeze({ dependencies, conflicts });
}

type ArtifactIdentityRead = Readonly<{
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

function artifactIdentity(read: WorkshopRegistryReleaseCoreRead): ArtifactIdentityRead {
  return {
    packageRecordId: read.packageRecordId,
    packageId: read.packageId,
    version: read.version,
    buildEnvelope: read.buildEnvelope,
    buildHash: read.buildHash,
    signingKeyId: read.signingKeyId,
    store: read.artifactStore,
    storeIdentity: read.artifactStoreIdentity,
    pathname: read.artifactPathname,
    url: read.artifactUrl,
    downloadUrl: read.artifactDownloadUrl,
    sha256: read.artifactSha256,
    byteLength: read.artifactByteLength,
    contentType: read.artifactContentType,
  };
}

function verifyArtifact(
  read: ArtifactIdentityRead,
  expectedEnvironment: WorkshopRegistryEnvironment,
  expectedPublicOrigin: string,
  publication: WorkshopRegistryPublicationReadPort,
) {
  const build = publication.decodeBuild(read.buildEnvelope, read.buildHash);
  const plan = build.buildPlan.data;
  const lineage = plan.sourceLineage;
  const expectedPathname = publication.releaseArtifactPathname(
    read.packageRecordId,
    read.version,
  );
  const expectedUrl = publication.objectUrl(expectedPublicOrigin, expectedPathname);
  let providerPathname: string | null = null;
  try {
    const providerUrl = new URL(read.url);
    if (
      providerUrl.protocol === 'https:'
      && providerUrl.username === ''
      && providerUrl.password === ''
      && providerUrl.search === ''
      && providerUrl.hash === ''
      && providerUrl.toString() === read.url
    ) providerPathname = providerUrl.pathname;
  } catch {
    // The common invariant below fails closed.
  }
  const validStore = read.store === 'private'
    ? (
        read.storeIdentity
          === publication.privateStoreIdentityForEnvironment(expectedEnvironment)
        && read.downloadUrl === null
        && providerPathname === `/${expectedPathname}`
      )
    : (
        read.storeIdentity
          === publication.publicStoreIdentityForEnvironment(expectedEnvironment)
        && read.url === expectedUrl
        && read.downloadUrl !== null
        && publication.downloadUrlMatchesObjectUrl(read.url, read.downloadUrl)
      );
  if (
    plan.environment !== expectedEnvironment
    || plan.trustDomain !== expectedEnvironment
    || plan.publicOrigin !== expectedPublicOrigin
    || lineage.packageRecordId !== read.packageRecordId
    || lineage.packageId !== read.packageId
    || lineage.version !== read.version
    || read.pathname !== expectedPathname
    || !validStore
    || read.sha256 !== build.artifact.sha256
    || read.byteLength !== build.artifact.byteLength
    || read.contentType !== publication.artifactContentType
    || read.signingKeyId !== build.signedManifest.signature.keyId
  ) {
    throw new TypeError('Registry artifact does not match its frozen publication build');
  }
  return build;
}

type VerifiedReleaseProjection = Readonly<{
  read: WorkshopRegistryExactReleaseRead;
  packageType: 'dlc' | 'mod';
  content: ReturnType<typeof decodeReleaseSnapshot>['content'];
  relations: ReturnType<typeof relationMaps>;
  build: ReturnType<typeof verifyArtifact>;
  entries: z.infer<typeof publicReleaseEntriesSchemaV1>;
  assets: z.infer<typeof publicReleaseAssetsSchemaV1>;
}>;

function compiledReadme(verified: VerifiedReleaseProjection): string | null {
  const { read, content, build } = verified;
  const compiled = compileDymodContent({
    submissionContent: content,
    verifiedPublicBlobs: read.assets.map((asset) => ({
      blobId: asset.blobId,
      url: asset.url,
      sha256: asset.sha256,
      mimeType: z.literal('image/webp').parse(asset.mimeType),
      width: asset.width,
      height: asset.height,
      byteLength: asset.byteLength,
    })),
  }, {
    profile: build.buildPlan.data.buildProfile.contentCompiler,
  });
  const { files: ignoredFiles, ...signedSource } = build.signedManifest.manifest.payload;
  void ignoredFiles;
  const compiledFiles = compiled.files.map((file) => ({
    path: file.path,
    sha256: createHash('sha256').update(file.bytes).digest('hex'),
    byteLength: file.bytes.byteLength,
  })).sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
  const signedFiles = [...build.signedManifest.manifest.payload.files]
    .sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
  if (
    requireCanonicalJson(compiled.manifestPayloadSource)
      !== requireCanonicalJson(signedSource)
    || requireCanonicalJson(compiledFiles) !== requireCanonicalJson(signedFiles)
  ) {
    throw new TypeError('Registry compiler projection differs from the signed release');
  }
  const readme = compiled.files.find(({ path }) => path === 'README.md');
  return readme ? utf8Decoder.decode(readme.bytes) : null;
}

function verifyExactRelease(
  read: WorkshopRegistryExactReleaseRead,
  packageType: 'dlc' | 'mod',
  expectedEnvironment: WorkshopRegistryEnvironment,
  expectedPublicOrigin: string,
  publication: WorkshopRegistryPublicationReadPort,
): VerifiedReleaseProjection {
  const { content } = decodeReleaseSnapshot(read.release, publication);
  const relations = relationMaps(read);
  const build = verifyArtifact(
    artifactIdentity(read.release),
    expectedEnvironment,
    expectedPublicOrigin,
    publication,
  );
  const plan = build.buildPlan.data;
  const lineage = plan.sourceLineage;
  if (
    plan.plannedReleaseId !== read.release.releaseId
    || lineage.releasePublicationId !== read.release.releasePublicationId
    || lineage.packageRecordId !== read.release.packageRecordId
    || lineage.packageId !== read.release.packageId
    || lineage.version !== read.release.version
    || lineage.submissionId !== read.release.releaseSubmissionId
    || lineage.contentHash !== read.release.releaseContentHash
    || plan.environment !== read.release.environment
    || requireCanonicalJson(relations.dependencies)
      !== requireCanonicalJson(build.signedManifest.manifest.payload.dependencies)
    || requireCanonicalJson(relations.conflicts)
      !== requireCanonicalJson(build.signedManifest.manifest.payload.conflicts)
  ) {
    throw new TypeError('Registry relations differ from the signed release');
  }

  const entries = publicReleaseEntriesSchemaV1.parse(read.entries.map((entry) => ({
    entryId: `entry_${entry.entryId}`,
    kind: entry.kind,
    ordinal: entry.ordinal,
    defaultEnabled: entry.defaultEnabled,
  })));
  const signedPayload = build.signedManifest.manifest.payload;
  const signedEntries = signedPayload.entries;
  if (
    entries.length !== Object.keys(signedEntries).length
    || entries.some((entry) => {
      const signed = signedEntries[entry.entryId];
      const expectedOrdinal = entry.kind === 'regex'
        ? signedPayload.ordering.regexOrder.indexOf(entry.entryId)
        : signedPayload.ordering.worldbookOrder.indexOf(entry.entryId);
      return signed === undefined
        || signed.type !== entry.kind
        || signed.defaultEnabled !== entry.defaultEnabled
        || expectedOrdinal !== entry.ordinal;
    })
  ) {
    throw new TypeError('Registry entries differ from the signed release');
  }

  const assets = publicReleaseAssetsSchemaV1.parse(read.assets.map((asset) => ({
    assetId: `asset_${asset.assetId}`,
    label: asset.label,
    path: asset.virtualPath,
    blobId: asset.blobId,
    sha256: asset.sha256,
    mimeType: asset.mimeType,
    width: asset.width,
    height: asset.height,
    byteLength: asset.byteLength,
    url: asset.url,
  })));
  if (
    assets.length !== Object.keys(content.assets).length
    || assets.some((asset) => {
      const authoring = content.assets[asset.assetId];
      return authoring === undefined
        || authoring.label !== asset.label
        || authoring.path !== asset.path
        || authoring.blobId !== asset.blobId;
    })
  ) {
    throw new TypeError('Registry assets differ from the frozen authoring release');
  }
  if (Date.parse(read.release.publishedAt) < Date.parse(build.builtAt)) {
    throw new TypeError('Registry release predates its verified publication build');
  }

  return Object.freeze({
    read,
    packageType,
    content,
    relations,
    build,
    entries,
    assets,
  });
}

function projectReleaseOverview(
  verified: VerifiedReleaseProjection,
): PublicReleaseOverviewV1 {
  const { read, packageType, content, relations, entries, assets } = verified;
  const contentCounts = {
    worldbook: 0,
    character: 0,
    regex: 0,
    assets: assets.length,
  };
  for (const entry of entries) contentCounts[entry.kind] += 1;

  return publicReleaseOverviewSchemaV1.parse({
    packageId: read.release.packageId,
    type: packageType,
    version: read.release.version,
    displayName: content.package.displayName,
    summary: content.summary,
    contentCounts,
    relationCounts: {
      dependencies: Object.keys(relations.dependencies).length,
      conflicts: Object.keys(relations.conflicts).length,
    },
    hasReadme: content.readme !== null,
    artifact: {
      sha256: read.release.artifactSha256,
      byteLength: read.release.artifactByteLength,
      contentType: read.release.artifactContentType,
      downloadUrl: registryArtifactDownloadApiPath(
        read.release.packageId,
        read.release.version,
      ),
    },
    signingKeyId: read.release.signingKeyId,
    publishedAt: read.release.publishedAt,
  });
}

function projectReleaseReadme(
  verified: VerifiedReleaseProjection,
): PublicReleaseReadmeV1 {
  const compiled = compiledReadme(verified);
  return publicReleaseReadmeSchemaV1.parse({
    packageId: verified.read.release.packageId,
    version: verified.read.release.version,
    ...createPublicReleaseReadmePreview(compiled),
    rawUrl: registryReleaseReadmeRawApiPath(
      verified.read.release.packageId,
      verified.read.release.version,
    ),
    allowedImageUrls: verified.assets.map(({ url }) => url),
  });
}

function projectReleaseReadmeSource(
  verified: VerifiedReleaseProjection,
): PublicReleaseReadmeSourceV1 {
  return publicReleaseReadmeSourceSchemaV1.parse({
    packageId: verified.read.release.packageId,
    version: verified.read.release.version,
    readme: compiledReadme(verified),
  });
}

function projectReleaseEntries(
  verified: VerifiedReleaseProjection,
): PublicReleaseEntriesV1 {
  return publicReleaseEntriesProjectionSchemaV1.parse({
    packageId: verified.read.release.packageId,
    version: verified.read.release.version,
    entries: verified.entries,
  });
}

function projectReleaseAssets(
  verified: VerifiedReleaseProjection,
): PublicReleaseAssetsV1 {
  return publicReleaseAssetsProjectionSchemaV1.parse({
    packageId: verified.read.release.packageId,
    version: verified.read.release.version,
    assets: verified.assets,
  });
}

function projectReleaseRelations(
  verified: VerifiedReleaseProjection,
): PublicReleaseRelationsV1 {
  const candidates = [
    ...Object.entries(verified.relations.dependencies).map(([targetId, range]) => ({
      kind: 'dependency' as const,
      targetId,
      range,
    })),
    ...Object.entries(verified.relations.conflicts).map(([targetId, range]) => ({
      kind: 'conflict' as const,
      targetId,
      range,
    })),
  ].sort((left, right) => {
    const byTargetId = compareBinaryText(left.targetId, right.targetId);
    if (byTargetId !== 0) return byTargetId;
    return left.kind === 'dependency' ? -1 : 1;
  });
  const preview = candidates.slice(0, MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS);
  return publicReleaseRelationsProjectionSchemaV1.parse({
    packageId: verified.read.release.packageId,
    version: verified.read.release.version,
    dependencies: preview
      .filter(({ kind }) => kind === 'dependency')
      .map(({ targetId, range }) => ({ targetId, range })),
    conflicts: preview
      .filter(({ kind }) => kind === 'conflict')
      .map(({ targetId, range }) => ({ targetId, range })),
    truncated: candidates.length > preview.length,
    completeArtifactUrl: registryArtifactDownloadApiPath(
      verified.read.release.packageId,
      verified.read.release.version,
    ),
  });
}

function projectArtifactRedirect(
  read: WorkshopRegistryArtifactRead,
  expectedEnvironment: WorkshopRegistryEnvironment,
  expectedPublicOrigin: string,
  publication: WorkshopRegistryPublicationReadPort,
): WorkshopRegistryArtifactRedirect {
  verifyArtifact(
    read,
    expectedEnvironment,
    expectedPublicOrigin,
    publication,
  );
  if (read.store !== 'public' || read.downloadUrl === null) {
    throw new TypeError('Private artifacts never produce compatibility redirects');
  }
  const data = artifactDownloadResponseDataSchemaV1.parse({
    packageId: read.packageId,
    version: read.version,
    artifact: {
      sha256: read.sha256,
      byteLength: read.byteLength,
      contentType: read.contentType,
      downloadUrl: registryArtifactDownloadApiPath(read.packageId, read.version),
    },
    signingKeyId: read.signingKeyId,
  });
  return Object.freeze({
    ...data,
    location: immutableArtifactLocationSchema.parse(read.downloadUrl),
  });
}

type ComponentTargetCandidate = Readonly<{
  kind: 'component';
  targetId: string;
  displayName: string;
  availableVersions: readonly string[];
  availableVersionsTruncated: boolean;
}>;

type PackageTargetCandidate = Readonly<{
  kind: 'package';
  targetId: string;
  read: WorkshopRegistryTargetPackageRead;
}>;

type RegistryTargetCandidate = ComponentTargetCandidate | PackageTargetCandidate;

function sortedCardCatalog(
  cardCatalog: readonly PublishedCardManifestSnapshot[],
): PublishedCardManifestSnapshot[] {
  return [...cardCatalog].sort((left, right) => (
    semver.rcompare(left.manifest.coreVersion, right.manifest.coreVersion)
  ));
}

function componentMatchesQuery(
  targetId: string,
  displayName: string,
  query: string,
): boolean {
  const normalized = query.toLowerCase();
  return targetId.toLowerCase().includes(normalized)
    || displayName.toLowerCase().includes(normalized);
}

function componentTargetCandidates(
  cardCatalog: readonly PublishedCardManifestSnapshot[],
  query: string,
  afterTargetId: string | null,
): ComponentTargetCandidate[] {
  const components = new Map<string, {
    displayNames: Map<string, string>;
    versions: Set<string>;
  }>();
  for (const snapshot of cardCatalog) {
    for (const component of snapshot.manifest.components) {
      const existing = components.get(component.id) ?? {
        displayNames: new Map<string, string>(),
        versions: new Set<string>(),
      };
      existing.displayNames.set(snapshot.manifest.coreVersion, component.displayName);
      existing.versions.add(snapshot.manifest.coreVersion);
      components.set(component.id, existing);
    }
  }

  const targets: ComponentTargetCandidate[] = [];
  for (const [rawTargetId, component] of components) {
    const targetId = cardComponentIdSchemaV1.parse(rawTargetId);
    const versions = [...component.versions].sort(semver.rcompare);
    const latestVersion = versions[0];
    if (latestVersion === undefined) throw new TypeError('Registry component has no version');
    const displayName = component.displayNames.get(latestVersion) ?? targetId;
    if (
      (afterTargetId !== null && compareBinaryText(targetId, afterTargetId) <= 0)
      || !componentMatchesQuery(targetId, displayName, query)
    ) continue;
    targets.push({
      kind: 'component',
      targetId,
      displayName,
      availableVersions: versions.slice(0, MAX_REGISTRY_TARGET_AVAILABLE_VERSIONS),
      availableVersionsTruncated:
        versions.length > MAX_REGISTRY_TARGET_AVAILABLE_VERSIONS,
    });
  }
  return targets.sort((left, right) => compareBinaryText(left.targetId, right.targetId));
}

function packageTargetCandidate(read: WorkshopRegistryTargetPackageRead): PackageTargetCandidate {
  packageIdSchemaV1.parse(read.packageId);
  if (read.releases.length === 0) {
    throw new TypeError('Registry target package has no bounded release projection');
  }
  return { kind: 'package', targetId: read.packageId, read };
}

async function readPackageDependencyClosure<Transaction>(
  persistence: WorkshopRegistryPersistence<Transaction>,
  transaction: Transaction,
  seedPackageIds: readonly string[],
): Promise<ReadonlyMap<string, WorkshopRegistryTargetDependencyNodeRead>> {
  const nodes = new Map<string, WorkshopRegistryTargetDependencyNodeRead>();
  const visited = new Set<string>();
  let pending = [...new Set(seedPackageIds)].sort(compareBinaryText);

  while (pending.length > 0) {
    if (visited.size + pending.length > MAX_REGISTRY_TARGET_DEPENDENCY_NODES) {
      throw new TypeError('Registry target dependency closure exceeds its V1 bound');
    }
    pending.forEach((packageId) => visited.add(packageId));
    const reads = await persistence.readLatestTargetDependencyNodes(
      transaction,
      pending,
    );
    const next = new Set<string>();
    for (const read of reads) {
      if (nodes.has(read.packageId)) {
        throw new TypeError('Registry target dependency closure contains duplicate packages');
      }
      nodes.set(read.packageId, read);
      for (const dependencyId of Object.keys(read.dependencies)) {
        const packageDependency = packageIdSchemaV1.safeParse(dependencyId);
        if (packageDependency.success && !visited.has(packageDependency.data)) {
          next.add(packageDependency.data);
        }
      }
    }
    pending = [...next].sort(compareBinaryText);
  }
  return nodes;
}

function manifestComponentNodes(
  snapshot: PublishedCardManifestSnapshot,
): SelectedResolutionNode[] {
  return snapshot.manifest.components.map((component) => ({
    id: component.id,
    kind: 'component',
    version: snapshot.manifest.coreVersion,
    dependencies: component.dependencies,
    conflicts: component.conflicts,
  }));
}

function selectedGraphNodes(
  snapshot: PublishedCardManifestSnapshot,
  packageReads: ReadonlyMap<string, WorkshopRegistryTargetDependencyNodeRead>,
): SelectedResolutionNode[] {
  const rawNodes: SelectedResolutionNode[] = [
    ...manifestComponentNodes(snapshot),
    ...[...packageReads.values()].map((read) => ({
      id: read.packageId,
      kind: read.type,
      version: read.version,
      dependencies: read.dependencies,
      conflicts: {},
    })),
  ];
  const knownIds = new Set(rawNodes.map(({ id }) => id));
  return rawNodes.map((node) => ({
    ...node,
    dependencies: Object.fromEntries(Object.entries(node.dependencies).filter(
      ([dependencyId]) => knownIds.has(dependencyId),
    )),
  }));
}

function knownCoreDependencyPath(
  targetId: string,
  cardCatalog: readonly PublishedCardManifestSnapshot[],
  packageReads: ReadonlyMap<string, WorkshopRegistryTargetDependencyNodeRead>,
) {
  for (const snapshot of cardCatalog) {
    const nodes = selectedGraphNodes(snapshot, packageReads);
    if (!nodes.some(({ id }) => id === targetId)) continue;
    const path = findSelectedDependencyPathToCore(nodes, targetId);
    if (path === null) continue;
    return path.map(({ dependentId, dependencyId, range }) => ({
      declaredById: dependentId,
      targetId: dependencyId,
      range,
    }));
  }
  throw new TypeError('Registry target has no trusted dependency path to daoyuan.core');
}

function packageSeedsForComponentCandidates(
  candidates: readonly ComponentTargetCandidate[],
  cardCatalog: readonly PublishedCardManifestSnapshot[],
): string[] {
  const componentIds = new Set(candidates.map(({ targetId }) => targetId));
  const packageIds = new Set<string>();
  for (const snapshot of cardCatalog) {
    for (const component of snapshot.manifest.components) {
      if (!componentIds.has(component.id)) continue;
      for (const dependencyId of Object.keys(component.dependencies)) {
        const parsed = packageIdSchemaV1.safeParse(dependencyId);
        if (parsed.success) packageIds.add(parsed.data);
      }
    }
  }
  return [...packageIds];
}

function projectTargetCandidate(
  candidate: RegistryTargetCandidate,
  cardCatalog: readonly PublishedCardManifestSnapshot[],
  packageReads: ReadonlyMap<string, WorkshopRegistryTargetDependencyNodeRead>,
) {
  const path = knownCoreDependencyPath(candidate.targetId, cardCatalog, packageReads);
  if (candidate.kind === 'component') {
    return {
      ...candidate,
      knownCoreDependencyPath: path,
    };
  }

  const releases = sortReleaseRows(candidate.read.releases);
  const latest = releases[0];
  if (
    latest === undefined
    || latest.packageId !== candidate.targetId
    || releases.some((release) => (
      release.packageRecordId !== candidate.read.packageRecordId
      || release.packageId !== candidate.targetId
    ))
  ) {
    throw new TypeError('Registry target releases disagree on package identity');
  }
  const availableVersions = releases
    .slice(0, MAX_REGISTRY_TARGET_AVAILABLE_VERSIONS)
    .map(({ version }) => version);
  return {
    kind: 'package' as const,
    targetId: candidate.targetId,
    type: candidate.read.type,
    latestRelease: projectReleaseSummary(latest),
    publisher: publicPublisher(candidate.read.publisher),
    availableVersions,
    availableVersionsTruncated:
      releases.length > MAX_REGISTRY_TARGET_AVAILABLE_VERSIONS,
    knownCoreDependencyPath: path,
  };
}

export function createWorkshopRegistryService<Transaction>(
  dependencies: WorkshopRegistryServiceDependencies<Transaction>,
): WorkshopRegistryService {
  type ListInput = Readonly<{
    query: string | null;
    type: 'all' | 'dlc' | 'mod';
    cursor: string | null;
    limit: number;
    publisherId: string | null;
  }>;

  const listInTransaction = async (
    transaction: Transaction,
    input: ListInput,
  ): Promise<PackageListResponseDataV1> => {
    const cursorScope = {
      query: input.query,
      type: input.type,
      publisherId: input.publisherId,
    };
    const after = input.cursor === null
      ? null
      : await decodePackageListCursor(input.cursor, cursorScope);
    const rows = await dependencies.persistence.listLatestReleases(transaction, {
      query: input.query,
      type: input.type,
      publisherId: input.publisherId,
      after,
      limit: input.limit + 1,
    });
    const projected = rows.map(projectListItem);
    const items = projected.slice(0, input.limit);
    const last = items.at(-1);
    const nextCursor = projected.length > input.limit && last
      ? await encodePackageListCursor({
          latestPublishedAt: last.latestRelease.publishedAt,
          packageId: last.packageId,
        }, cursorScope)
      : null;
    return packageListResponseDataSchemaV1.parse({ items, nextCursor });
  };

  const readPackageAndHistory = async (transaction: Transaction, packageId: string) => {
    const workshopPackage = requireVisiblePackage(
      await dependencies.persistence.readVisiblePackage(transaction, packageId),
      packageId,
    );
    const releaseRows = sortReleaseRows(
      await dependencies.persistence.readReleaseSummaries(
        transaction,
        workshopPackage.packageRecordId,
        MAX_REGISTRY_RELEASE_HISTORY_ITEMS + 1,
      ),
    );
    if (releaseRows.length > MAX_REGISTRY_RELEASE_HISTORY_ITEMS) {
      throw new TypeError('Registry release history exceeds its V1 bound');
    }
    if (releaseRows.length === 0) throw new TypeError('Published package has no releases');
    const history = publicReleaseHistorySchemaV1.parse({
      packageId,
      type: workshopPackage.type,
      releases: releaseRows.map(projectReleaseSummary),
    });
    return Object.freeze({ workshopPackage, releaseRows, history });
  };

  const readVerifiedRelease = async (
    transaction: Transaction,
    workshopPackage: WorkshopRegistryVisiblePackageRead & Readonly<{ packageId: string }>,
    version: string,
  ): Promise<VerifiedReleaseProjection> => {
    const exact = await dependencies.persistence.readExactRelease(
      transaction,
      workshopPackage.packageRecordId,
      version,
    );
    if (!exact) throw notFound('RELEASE_NOT_FOUND');
    return verifyExactRelease(
      exact,
      workshopPackage.type,
      dependencies.expectedEnvironment,
      dependencies.publicOrigin,
      dependencies.publication,
    );
  };

  const readVerifiedReleaseByIdentity = async (
    transaction: Transaction,
    packageId: string,
    version: string,
  ): Promise<VerifiedReleaseProjection> => {
    const workshopPackage = requireVisiblePackage(
      await dependencies.persistence.readVisiblePackage(transaction, packageId),
      packageId,
    );
    return readVerifiedRelease(transaction, workshopPackage, version);
  };

  const readLatestPackagePage = async (transaction: Transaction, packageId: string) => {
    const context = await readPackageAndHistory(transaction, packageId);
    const latest = context.releaseRows[0];
    if (!latest) throw new TypeError('Published package has no release');
    const release = await readVerifiedRelease(
      transaction,
      context.workshopPackage,
      latest.version,
    );
    const detail = publicPackageDetailSchemaV1.parse({
      packageId,
      type: context.workshopPackage.type,
      publisher: publicPublisher(context.workshopPackage.publisher),
      latestRelease: projectReleaseOverview(release),
    });
    return Object.freeze({ detail, history: context.history });
  };

  return Object.freeze({
    async listPackages(query) {
      return protectRegistryRead(async () => {
        const input = packageListQueryCodec.decode(query).data;
        return dependencies.runRead((transaction) => (
          listInTransaction(transaction, { ...input, publisherId: null })
        ));
      });
    },

    async getLatestPackage(input) {
      return protectRegistryRead(async () => {
        const packageId = parsePackageId(input.packageId);
        const page = await dependencies.runRead((transaction) => (
          readLatestPackagePage(transaction, packageId)
        ));
        return page.detail;
      });
    },

    async getLatestPackagePage(input) {
      return protectRegistryRead(async () => {
        const packageId = parsePackageId(input.packageId);
        return dependencies.runRead((transaction) => (
          readLatestPackagePage(transaction, packageId)
        ));
      });
    },

    async getReleaseHistory(input) {
      return protectRegistryRead(async () => {
        const packageId = parsePackageId(input.packageId);
        const context = await dependencies.runRead((transaction) => (
          readPackageAndHistory(transaction, packageId)
        ));
        return context.history;
      });
    },

    async getExactRelease(input) {
      return protectRegistryRead(async () => {
        const packageId = parsePackageId(input.packageId);
        const version = parseVersion(input.version);
        return dependencies.runRead(async (transaction) => projectReleaseOverview(
          await readVerifiedReleaseByIdentity(transaction, packageId, version),
        ));
      });
    },

    async getReleaseReadme(input) {
      return protectRegistryRead(async () => {
        const packageId = parsePackageId(input.packageId);
        const version = parseVersion(input.version);
        return dependencies.runRead(async (transaction) => projectReleaseReadme(
          await readVerifiedReleaseByIdentity(transaction, packageId, version),
        ));
      });
    },

    async getReleaseReadmeSource(input) {
      return protectRegistryRead(async () => {
        const packageId = parsePackageId(input.packageId);
        const version = parseVersion(input.version);
        return dependencies.runRead(async (transaction) => projectReleaseReadmeSource(
          await readVerifiedReleaseByIdentity(transaction, packageId, version),
        ));
      });
    },

    async getReleaseEntries(input) {
      return protectRegistryRead(async () => {
        const packageId = parsePackageId(input.packageId);
        const version = parseVersion(input.version);
        return dependencies.runRead(async (transaction) => projectReleaseEntries(
          await readVerifiedReleaseByIdentity(transaction, packageId, version),
        ));
      });
    },

    async getReleaseAssets(input) {
      return protectRegistryRead(async () => {
        const packageId = parsePackageId(input.packageId);
        const version = parseVersion(input.version);
        return dependencies.runRead(async (transaction) => projectReleaseAssets(
          await readVerifiedReleaseByIdentity(transaction, packageId, version),
        ));
      });
    },

    async getReleaseRelations(input) {
      return protectRegistryRead(async () => {
        const packageId = parsePackageId(input.packageId);
        const version = parseVersion(input.version);
        return dependencies.runRead(async (transaction) => projectReleaseRelations(
          await readVerifiedReleaseByIdentity(transaction, packageId, version),
        ));
      });
    },

    async getExactReleasePage(input) {
      return protectRegistryRead(async () => {
        const packageId = parsePackageId(input.packageId);
        const version = parseVersion(input.version);
        return dependencies.runRead(async (transaction) => {
          const context = await readPackageAndHistory(transaction, packageId);
          const release = projectReleaseOverview(await readVerifiedRelease(
            transaction,
            context.workshopPackage,
            version,
          ));
          const latestRelease = context.history.releases[0];
          if (!latestRelease) throw new TypeError('Published package has no release');
          return Object.freeze({
            package: Object.freeze({
              packageId,
              type: context.workshopPackage.type,
              publisher: publicPublisher(context.workshopPackage.publisher),
              latestRelease,
            }),
            release,
            history: context.history,
          });
        });
      });
    },

    async getPublisher(input) {
      return protectRegistryRead(async () => {
        const publisherId = parsePublisherId(input.publisherId);
        const publisher = await dependencies.runRead((transaction) => (
          dependencies.persistence.readPublicPublisher(transaction, publisherId)
        ));
        if (!publisher) throw notFound('PUBLISHER_NOT_FOUND');
        return publicPublisherDetailSchemaV1.parse(publicPublisher(publisher));
      });
    },

    async listPublisherPackages(rawPublisherId, query) {
      return protectRegistryRead(async () => {
        const publisherId = parsePublisherId(rawPublisherId);
        const input = publisherPackageListQueryCodec.decode(query).data;
        return dependencies.runRead(async (transaction) => {
          const publisher = await dependencies.persistence.readPublicPublisher(
            transaction,
            publisherId,
          );
          if (!publisher) throw notFound('PUBLISHER_NOT_FOUND');
          return listInTransaction(transaction, {
            ...input,
            type: 'mod',
            publisherId,
          });
        });
      });
    },

    async getPublisherPage(rawPublisherId, query) {
      return protectRegistryRead(async () => {
        const publisherId = parsePublisherId(rawPublisherId);
        const input = publisherPackageListQueryCodec.decode(query).data;
        return dependencies.runRead(async (transaction) => {
          const publisher = await dependencies.persistence.readPublicPublisher(
            transaction,
            publisherId,
          );
          if (!publisher) throw notFound('PUBLISHER_NOT_FOUND');
          const packages = await listInTransaction(transaction, {
            ...input,
            type: 'mod',
            publisherId,
          });
          return Object.freeze({
            publisher: publicPublisherDetailSchemaV1.parse(publicPublisher(publisher)),
            packages,
          });
        });
      });
    },

    async listTargets(query) {
      return protectRegistryRead(async () => {
        const input = registryTargetsQueryCodec.decode(query).data;
        const cursorScope = { query: input.query };
        const after = input.cursor === null
          ? null
          : await decodeRegistryTargetsCursor(input.cursor, cursorScope);
        const cardCatalog = sortedCardCatalog(await dependencies.loadCardCatalog());
        if (cardCatalog.length === 0) {
          throw new TypeError('Registry target search requires a published CardManifest');
        }

        return dependencies.runRead(async (transaction) => {
          const desiredCandidates = input.limit + 1;
          const componentCandidates = componentTargetCandidates(
            cardCatalog,
            input.query,
            after?.targetId ?? null,
          ).slice(0, desiredCandidates);
          // CardComponent IDs use the `daoyuan.` namespace, which sorts before
          // the `dlc:` and `mod:` package namespaces under the shared binary order.
          const remainingCandidates = desiredCandidates - componentCandidates.length;
          const packageCandidates = remainingCandidates > 0
            ? (await dependencies.persistence.searchTargetPackages(transaction, {
                query: input.query,
                afterTargetId: after?.targetId ?? null,
                limit: remainingCandidates,
                versionLimit: MAX_REGISTRY_TARGET_AVAILABLE_VERSIONS + 1,
              })).map(packageTargetCandidate)
            : [];
          const candidates: RegistryTargetCandidate[] = [
            ...componentCandidates,
            ...packageCandidates,
          ];
          candidates.sort((left, right) => compareBinaryText(left.targetId, right.targetId));
          const pageCandidates = candidates.slice(0, input.limit);

          const packageSeedIds = [
            ...pageCandidates
              .filter((candidate): candidate is PackageTargetCandidate => (
                candidate.kind === 'package'
              ))
              .map(({ targetId }) => targetId),
            ...packageSeedsForComponentCandidates(
              pageCandidates.filter((candidate): candidate is ComponentTargetCandidate => (
                candidate.kind === 'component'
              )),
              cardCatalog,
            ),
          ];
          const packageReads = await readPackageDependencyClosure(
            dependencies.persistence,
            transaction,
            packageSeedIds,
          );
          const targets = pageCandidates.map((candidate) => (
            projectTargetCandidate(candidate, cardCatalog, packageReads)
          ));
          const last = targets.at(-1);
          const nextCursor = candidates.length > input.limit && last
            ? await encodeRegistryTargetsCursor(
                { targetId: last.targetId },
                cursorScope,
              )
            : null;
          return registryTargetsResponseDataSchemaV1.parse({ targets, nextCursor });
        });
      });
    },

    async getArtifactRedirect(input) {
      return protectRegistryRead(async () => {
        const packageId = parsePackageId(input.packageId);
        const version = parseVersion(input.version);
        return dependencies.runRead(async (transaction) => {
          const workshopPackage = requireVisiblePackage(
            await dependencies.persistence.readVisiblePackage(transaction, packageId),
            packageId,
          );
          const artifact = await dependencies.persistence.readArtifact(
            transaction,
            workshopPackage.packageRecordId,
            version,
          );
          if (!artifact) throw notFound('RELEASE_NOT_FOUND');
          return projectArtifactRedirect(
            artifact,
            dependencies.expectedEnvironment,
            dependencies.publicOrigin,
            dependencies.publication,
          );
        });
      });
    },
  });
}
