import { createDymodTestWorldbook, dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { expect } from 'vitest';
import { notInArray, sql } from 'drizzle-orm';
import { getDownloadUrl } from '@vercel/blob';
import sharp from 'sharp';
import {
  legacyAuthoringDraftCodecV3,
  materializedAuthoringDraftDataSchema,
} from '@daoyuan/domain/mod-content/draft';
import {
  createStoredValidationSnapshot,
  createTestEntryContentStore,
} from '@daoyuan/domain/submission/testing/validation-fixtures';
import { createEd25519DymodManifestSigner, createEd25519DymodManifestVerifier } from '@daoyuan/domain/dymod/signing';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  PUBLICATION_BUILD_PROFILE_V4,
  frozenPublicationPlanDataSchemaV4,
  publicationBuildPlanCodec,
  type PublicationBuildProfile,
} from '@daoyuan/publication/domain/build-plan';
import {
  publicStoreIdentityForEnvironment,
} from '@daoyuan/publication/domain/shared';
import {
  trustedCatalogSnapshotDataSchemaV2,
  trustedCatalogSnapshotEnvelopeSchemaV1,
} from '@daoyuan/domain/resolution/contracts';
import {
  projectStoredValidationSnapshotToSubmissionContent,
  projectValidationSnapshotToSubmissionContent,
  submissionContentCodec,
} from '@daoyuan/domain/submission/content';
import {
  validationSnapshotCodec,
  validationSnapshotDataSchemaV3,
} from '@daoyuan/domain/submission/validation-snapshot';
import {
  buildPackageImageBlobPathname,
  buildPrivateImageBlobPathname,
  type PutWorkshopBlobInput,
  type WorkshopBlobMetadata,
  type WorkshopBlobPlatformPort,
  type WorkshopBlobStorePort,
} from '@daoyuan/blob/workshop';
import {
  withReplicaFixtureWrites,
  createWorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import {
  createDrizzleWorkshopPublicationPersistence,
} from '@daoyuan/publication/server/drizzle-persistence';
import {
  createWorkshopPublicationStepService,
} from '@daoyuan/publication/server/service';
import {
  decodePersistedPublicationBuild,
  decodePersistedPublicationBuildPlan,
  publicationCanonicalIdentity,
} from '@daoyuan/publication/server/canonical';
import {
  type SealPublicationBuildRecord,
} from '@daoyuan/publication/server/persistence';
import type { PublicationRegistryHandoff } from '@daoyuan/publication/server/registry-handoff';
import {
  verifyNormalizedPublicationImage,
} from '@daoyuan/publication/server';

const ids = {
  profile: '019b1022-8a8e-7a86-96e8-3d458ac38101',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac38102',
  workItem: '019b1022-8a8e-7a86-96e8-3d458ac38103',
  draft: '019b1022-8a8e-7a86-96e8-3d458ac38104',
  snapshot: '019b1022-8a8e-7a86-96e8-3d458ac38105',
  submission: '019b1022-8a8e-7a86-96e8-3d458ac38106',
  validationRun: '019b1022-8a8e-7a86-96e8-3d458ac38107',
  decision: '019b1022-8a8e-7a86-96e8-3d458ac38108',
  decisionAudit: '019b1022-8a8e-7a86-96e8-3d458ac38109',
  publication: '019b1022-8a8e-7a86-96e8-3d458ac3810a',
  initialAttempt: '019b1022-8a8e-7a86-96e8-3d458ac3810b',
  retryAttempt: '019b1022-8a8e-7a86-96e8-3d458ac3810c',
  supersedingAttempt: '019b1022-8a8e-7a86-96e8-3d458ac38115',
  plannedRelease: '019b1022-8a8e-7a86-96e8-3d458ac3810d',
  entry: '019b1022-8a8e-7a86-96e8-3d458ac3810e',
  artifactObject: '019b1022-8a8e-7a86-96e8-3d458ac3810f',
  build: '019b1022-8a8e-7a86-96e8-3d458ac38110',
  asset: '019b1022-8a8e-7a86-96e8-3d458ac38111',
  privateObject: '019b1022-8a8e-7a86-96e8-3d458ac38112',
  sourceUploadIntent: '019b1022-8a8e-7a86-96e8-3d458ac38113',
  assetObject: '019b1022-8a8e-7a86-96e8-3d458ac38114',
  sourceUploadRequest: '019b1022-8a8e-7a86-96e8-3d458ac38116',
  regexEntry: '019b1022-8a8e-7a86-96e8-3d458ac38117',
  scriptEntry: '019b1022-8a8e-7a86-96e8-3d458ac38118',
  secondScriptEntry: '019b1022-8a8e-7a86-96e8-3d458ac38119',
} as const;

const publisherId = `pub_v1_${'a'.repeat(32)}`;

const packageId = `mod:${publisherId}.snow`;

const relationTargetPackageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac38138';

const relationTargetPackageId = `mod:${publisherId}.frost`;

const entryId = `entry_${ids.entry}`;

const regexEntryId = `entry_${ids.regexEntry}`;

/** Script entries make every Publication fixture a mixed runtime package. */
const scriptEntryIds = [`entry_${ids.scriptEntry}`, `entry_${ids.secondScriptEntry}`] as const;

const signingKeyId = 'publication-integration-key-v1';

const publicOrigin = 'https://workshop-preview.public.blob.example.test';

const rulesetVersion = 'publication-integration-v1';

function publicationFixtureUuid(value: number): string {
  return `019b1022-8a8e-7a86-96e8-${value.toString(16).padStart(12, '0')}`;
}

function canonicalHash(value: unknown): string {
  return createHash('sha256')
    .update(requireCanonicalJson(value), 'utf8')
    .digest('hex');
}

function canonicalBytes(value: unknown): number {
  return Buffer.byteLength(requireCanonicalJson(value), 'utf8');
}

function worldbook() {
  return {
    ...createDymodTestWorldbook(),
    comment: 'Snow',
  };
}

const draft = materializedAuthoringDraftDataSchema.parse({
  contentVersion: dymodTestContentVersion,
  openingPresets: {},
  version: '1.0.0',
  displayName: 'Snow',
  summary: 'A publication integration fixture.',
  tags: ['story'],
  dependencies: { 'daoyuan.core': '^5.2.0' },
  conflicts: {},
  entries: {
    [entryId]: {
      type: 'worldbook',
      content: { displayName: 'Snow', worldbook: worldbook(), images: [] },
    },
    [regexEntryId]: {
      type: 'regex',
      content: {
        id: '7b6e4c1a-2f3d-4e5a-8b9c-0d1e2f3a4b5c',
        scriptName: 'Snow trim',
        disabled: false,
        runOnEdit: false,
        findRegex: '/\\s+$/g',
        trimStrings: [],
        replaceString: '',
        placement: [2],
        substituteRegex: 0,
        minDepth: null,
        maxDepth: null,
        markdownOnly: true,
        promptOnly: false,
      },
    },
    [scriptEntryIds[0]]: {
      type: 'script',
      content: {
        name: 'Round counter',
        enabled: true,
        content: 'export const rounds = 0;\nconsole.info("</scripts> stay inert");',
        info: 'Counts **rounds**.',
        button: { enabled: true, buttons: [{ name: 'Reset', visible: true }] },
        data: { rounds: 0, labels: ['spring', 'winter'] },
        export_with: { data: true, button: true },
      },
    },
    [scriptEntryIds[1]]: {
      type: 'script',
      content: {
        name: 'Status bar',
        enabled: false,
        content: 'export const ready = await Promise.resolve(true);',
        info: '',
        button: { enabled: false, buttons: [] },
        data: {},
        export_with: { data: false, button: true },
      },
    },
  },
  ordering: {
    openingPresetOrder: [],
    worldbookOrder: [entryId],
    regexOrder: [regexEntryId],
    styleOrder: [],
    // Reversed against ID order, so release ordinals must follow scriptOrder.
    scriptOrder: [scriptEntryIds[1], scriptEntryIds[0]],
  },
  readme: null,
  styles: {},
  assets: {},
});

const draftEnvelope = legacyAuthoringDraftCodecV3.encode(draft);

/** The Regex/script resources every frozen fixture record references. */
const fixtureEntryContent = createTestEntryContentStore();

/** Submitted content references the same objects as its validated snapshot. */
function storedSubmissionOf(materialized: Parameters<typeof createStoredValidationSnapshot>[0]) {
  const projected = projectStoredValidationSnapshotToSubmissionContent(
    createStoredValidationSnapshot(materialized, fixtureEntryContent).snapshot,
  );
  if (!projected.success) throw new TypeError('Publication fixture stored content is invalid');
  return projected.data;
}

function catalog(cardManifestHash: string) {
  return trustedCatalogSnapshotDataSchemaV2.parse({
    cardManifests: [{
      coreVersion: '5.2.0',
      cardManifestHash,
      components: [{
        id: 'daoyuan.core',
        required: true,
        dependencies: {},
        conflicts: {},
        entries: [],
      }],
    }],
    packages: [],
  });
}

const validationCatalog = catalog(`sha256:${'a'.repeat(64)}`);

const approvalCatalog = catalog(`sha256:${'b'.repeat(64)}`);

const validationCatalogEnvelope = {
  schemaVersion: 1 as const,
  data: validationCatalog,
};

const normalizedApprovalCatalogEnvelope = {
  schemaVersion: 1 as const,
  data: approvalCatalog,
};

const approvalCatalogEnvelope = {
  ...normalizedApprovalCatalogEnvelope,
  additiveRoot: 'preserved-catalog-root',
  data: {
    ...normalizedApprovalCatalogEnvelope.data,
    additiveData: { capability: 'future-catalog-reader' },
  },
};

const snapshotData = validationSnapshotDataSchemaV3.parse({
  packageRecordId: ids.packageRecord,
  packageId,
  packageType: 'mod',
  workItemId: ids.workItem,
  draftId: ids.draft,
  revision: 0,
  sourceDraftHash: canonicalHash(draftEnvelope),
  baseRelease: null,
  draft: draftEnvelope,
  assetSources: {},
  catalogHash: canonicalHash(validationCatalogEnvelope),
  trustedCatalog: validationCatalogEnvelope,
});

const storedSnapshotData = createStoredValidationSnapshot(snapshotData, fixtureEntryContent).snapshot;

/** The persisted Draft keeps references, as its frozen Snapshot does. */
const storedDraftEnvelope = storedSnapshotData.draft;

const snapshotEnvelope = validationSnapshotCodec.encode(storedSnapshotData);

const snapshotHash = canonicalHash(snapshotEnvelope);

// Frozen upstream facts keep Publication fixtures independent of Review and Validation.
const reportEnvelope = {
  schemaVersion: 1 as const,
  data: {
    validationRunId: ids.validationRun,
    snapshotId: ids.snapshot,
    draftId: ids.draft,
    revision: 0,
    sourceDraftHash: storedSnapshotData.sourceDraftHash,
    snapshotHash,
    catalogHash: snapshotData.catalogHash,
    rulesetVersion,
    status: 'completed',
    findings: [],
    summary: {
      errorCount: 0,
      warningCount: 0,
      infoCount: 0,
      gate: 'passed',
    },
  },
};

const reportHash = canonicalHash(reportEnvelope);

const projectedContent = projectValidationSnapshotToSubmissionContent(snapshotData);
if (!projectedContent.success) throw new TypeError('Publication fixture content is invalid');

const normalizedSubmissionEnvelope = submissionContentCodec.encode(storedSubmissionOf(snapshotData));

const submissionEnvelope = {
  ...normalizedSubmissionEnvelope,
  additiveRoot: 'preserved-content-root',
  data: {
    ...normalizedSubmissionEnvelope.data,
    additiveData: { capability: 'future-content-reader' },
  },
};

const contentHash = canonicalHash(submissionEnvelope);

const sourceLineage = {
  releasePublicationId: ids.publication,
  approvalDecisionId: ids.decision,
  submissionId: ids.submission,
  packageRecordId: ids.packageRecord,
  workItemId: ids.workItem,
  snapshotId: ids.snapshot,
  snapshotHash,
  validationRunId: ids.validationRun,
  rulesetVersion,
  reportHash,
  contentHash,
  packageId,
  version: draft.version,
  baseReleaseId: null,
} as const;

/** The plan a current approval freezes: compiler profile v4, package-shared images. */
const buildPlan = frozenPublicationPlanDataSchemaV4.parse({
  configuration: 'configured',
  plannedReleaseId: ids.plannedRelease,
  sourceLineage,
  environment: 'preview',
  trustDomain: 'preview',
  keyId: signingKeyId,
  buildProfile: PUBLICATION_BUILD_PROFILE_V4,
  publicStoreIdentity: 'workshop-preview-blob-public',
  publicOrigin,
  approvalCatalog: approvalCatalogEnvelope,
  approvalCatalogHash: canonicalHash(approvalCatalogEnvelope),
  frozenAt: '2026-07-19T00:00:00.000Z',
});

const normalizedBuildPlanEnvelope = publicationBuildPlanCodec.encode(buildPlan);

const buildPlanEnvelope = {
  ...normalizedBuildPlanEnvelope,
  additiveRoot: 'preserved-plan-root',
  data: {
    ...normalizedBuildPlanEnvelope.data,
    approvalCatalog: approvalCatalogEnvelope,
    additiveData: { capability: 'future-plan-reader' },
  },
};

const buildPlanHash = canonicalHash(buildPlanEnvelope);

const decisionEnvelope = {
  schemaVersion: 1 as const,
  data: { outcome: 'approved', note: 'Publication integration approval.' },
};

type PublicationAssetFactsOptions = Readonly<{
  /**
   * The profile frozen in the seeded plan. Pass PUBLICATION_BUILD_PROFILE_V3
   * for a publication approved before package-shared images, which keeps
   * publishing release-keyed images.
   */
  buildProfile?: PublicationBuildProfile;
}>;

async function publicationAssetFacts(options: PublicationAssetFactsOptions = {}) {
  const assetId = `asset_${ids.asset}`;
  const sourceBytes = await sharp({
    create: {
      width: 64,
      height: 64,
      channels: 4,
      background: { r: 90, g: 140, b: 210, alpha: 1 },
    },
  }).webp({ lossless: true }).toBuffer();
  const blurBytes = await sharp(sourceBytes).resize({
    width: 10,
    height: 10,
    fit: 'inside',
    withoutEnlargement: true,
  }).webp({ quality: 70 }).toBuffer();
  const sha256 = createHash('sha256').update(sourceBytes).digest('hex');
  const blobId = `sha256:${sha256}`;
  const metadata = {
    normalizerVersion: 'static-lossless-webp-v3' as const,
    blobId,
    sha256,
    mimeType: 'image/webp' as const,
    width: 64,
    height: 64,
    byteLength: sourceBytes.byteLength,
    blurDataURL: `data:image/webp;base64,${blurBytes.toString('base64')}`,
  };
  const frozenMetadata = {
    normalizerVersion: metadata.normalizerVersion,
    blobId: metadata.blobId,
    sha256: metadata.sha256,
    mimeType: metadata.mimeType,
    width: metadata.width,
    height: metadata.height,
    byteLength: metadata.byteLength,
    blurDataURL: metadata.blurDataURL,
  };
  const assetDraft = materializedAuthoringDraftDataSchema.parse({
    ...draft,
    readme: '![Snow](./assets/snow.webp)',
    assets: {
      [assetId]: {
        label: 'Snow asset',
        path: 'assets/snow.webp',
        blobId,
        source: {
          kind: 'draft_private',
          privateObjectId: ids.privateObject,
          blobId,
        },
      },
    },
  });
  const assetDraftEnvelope = legacyAuthoringDraftCodecV3.encode(assetDraft);
  const assetSnapshotData = validationSnapshotDataSchemaV3.parse({
    ...snapshotData,
    sourceDraftHash: canonicalHash(assetDraftEnvelope),
    draft: assetDraftEnvelope,
    assetSources: {
      [assetId]: {
        kind: 'draft_private',
        environment: 'preview',
        privateObjectId: ids.privateObject,
        ...frozenMetadata,
      },
    },
  });
  const assetStoredSnapshot = createStoredValidationSnapshot(assetSnapshotData, fixtureEntryContent).snapshot;
  const assetSnapshotEnvelope = validationSnapshotCodec.encode(assetStoredSnapshot);
  const assetSnapshotHash = canonicalHash(assetSnapshotEnvelope);
  const assetReportEnvelope = {
    schemaVersion: 1 as const,
    data: {
      ...reportEnvelope.data,
      sourceDraftHash: assetStoredSnapshot.sourceDraftHash,
      snapshotHash: assetSnapshotHash,
    },
  };
  const assetReportHash = canonicalHash(assetReportEnvelope);
  const projected = projectValidationSnapshotToSubmissionContent(assetSnapshotData);
  if (!projected.success) throw new TypeError('Publication asset fixture is invalid');
  const assetSubmissionEnvelope = submissionContentCodec.encode(storedSubmissionOf(assetSnapshotData));
  const assetContentHash = canonicalHash(assetSubmissionEnvelope);
  const assetBuildPlan = frozenPublicationPlanDataSchemaV4.parse({
    ...buildPlan,
    buildProfile: options.buildProfile ?? buildPlan.buildProfile,
    sourceLineage: {
      ...sourceLineage,
      snapshotHash: assetSnapshotHash,
      reportHash: assetReportHash,
      contentHash: assetContentHash,
    },
  });
  const normalizedAssetBuildPlanEnvelope = publicationBuildPlanCodec.encode(assetBuildPlan);
  const assetBuildPlanEnvelope = {
    ...normalizedAssetBuildPlanEnvelope,
    additiveRoot: 'preserved-plan-root',
    data: {
      ...normalizedAssetBuildPlanEnvelope.data,
      approvalCatalog: approvalCatalogEnvelope,
      additiveData: { capability: 'future-plan-reader' },
    },
  };
  return Object.freeze({
    assetId,
    sourceBytes,
    metadata: Object.freeze(metadata),
    sourcePathname: buildPrivateImageBlobPathname({
      packageRecordId: ids.packageRecord,
      draftId: ids.draft,
      privateObjectId: ids.privateObject,
      sha256,
    }),
    draftEnvelope: assetStoredSnapshot.draft,
    sourceDraftHash: assetStoredSnapshot.sourceDraftHash,
    snapshotEnvelope: assetSnapshotEnvelope,
    snapshotHash: assetSnapshotHash,
    reportEnvelope: assetReportEnvelope,
    reportHash: assetReportHash,
    submissionEnvelope: assetSubmissionEnvelope,
    contentHash: assetContentHash,
    buildPlanEnvelope: assetBuildPlanEnvelope,
    buildPlanHash: canonicalHash(assetBuildPlanEnvelope),
  });
}

function packageRelationPublicationFacts() {
  const relationDraft = materializedAuthoringDraftDataSchema.parse({
    ...draft,
    dependencies: { [relationTargetPackageId]: '^1.0.0' },
  });
  const relationDraftEnvelope = legacyAuthoringDraftCodecV3.encode(relationDraft);
  // Frozen v1 catalogs: their releases predate entry-content tags.
  const withTarget = (cardManifestHash: string) => (
    trustedCatalogSnapshotEnvelopeSchemaV1.shape.data.parse({
      ...catalog(cardManifestHash),
      packages: [{
        availability: 'available',
        id: relationTargetPackageId,
        type: 'mod',
        releases: [{
          availability: 'available',
          version: '1.0.0',
          artifactSha256: '7'.repeat(64),
          blobIds: [],
          dependencies: { 'daoyuan.core': '^5.2.0' },
          conflicts: {},
          entries: [],
        }],
      }],
    })
  );
  const relationValidationCatalogEnvelope = {
    schemaVersion: 1 as const,
    data: withTarget(`sha256:${'c'.repeat(64)}`),
  };
  const relationApprovalCatalogEnvelope = {
    schemaVersion: 1 as const,
    data: withTarget(`sha256:${'d'.repeat(64)}`),
  };
  const relationSnapshotData = validationSnapshotDataSchemaV3.parse({
    ...snapshotData,
    sourceDraftHash: canonicalHash(relationDraftEnvelope),
    draft: relationDraftEnvelope,
    catalogHash: canonicalHash(relationValidationCatalogEnvelope),
    trustedCatalog: relationValidationCatalogEnvelope,
  });
  const relationSnapshotEnvelope = validationSnapshotCodec.encode(createStoredValidationSnapshot(relationSnapshotData, fixtureEntryContent).snapshot);
  const relationSnapshotHash = canonicalHash(relationSnapshotEnvelope);
  const projected = projectValidationSnapshotToSubmissionContent(relationSnapshotData);
  if (!projected.success) {
    throw new TypeError('Package relation publication content is invalid');
  }
  const relationSubmissionEnvelope = submissionContentCodec.encode(storedSubmissionOf(relationSnapshotData));
  const relationContentHash = canonicalHash(relationSubmissionEnvelope);
  const relationSourceLineage = {
    ...sourceLineage,
    snapshotHash: relationSnapshotHash,
    contentHash: relationContentHash,
  };
  const relationBuildPlan = frozenPublicationPlanDataSchemaV4.parse({
    ...buildPlan,
    sourceLineage: relationSourceLineage,
    approvalCatalog: relationApprovalCatalogEnvelope,
    approvalCatalogHash: canonicalHash(relationApprovalCatalogEnvelope),
  });
  const relationBuildPlanEnvelope = publicationBuildPlanCodec.encode(relationBuildPlan);

  return Object.freeze({
    snapshotEnvelope: relationSnapshotEnvelope,
    snapshotHash: relationSnapshotHash,
    sourceDraftHash: relationSnapshotData.sourceDraftHash,
    submissionEnvelope: relationSubmissionEnvelope,
    contentHash: relationContentHash,
    buildPlanEnvelope: relationBuildPlanEnvelope,
    buildPlanHash: canonicalHash(relationBuildPlanEnvelope),
  });
}

type PublicStoredObject = Readonly<{
  bytes: Buffer;
  metadata: WorkshopBlobMetadata<'public'>;
}>;

type PrivateStoredObject = Readonly<{
  bytes: Buffer;
  metadata: WorkshopBlobMetadata<'private'>;
}>;

function stream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(Uint8Array.from(bytes));
      controller.close();
    },
  });
}

function bodyBytes(input: PutWorkshopBlobInput['body']): Buffer {
  if (typeof input === 'string') return Buffer.from(input, 'utf8');
  if (Buffer.isBuffer(input)) return Buffer.from(input);
  if (input instanceof ArrayBuffer) return Buffer.from(input);
  throw new TypeError('Unexpected publication test Blob body');
}

function createBlobPlatform(
  privateSource?: Readonly<{
    pathname: string;
    bytes: Buffer;
  }>,
  onPrivatePut?: () => void,
): WorkshopBlobPlatformPort {
  const publicObjects = new Map<string, PublicStoredObject>();
  const privateObjects = new Map<string, PrivateStoredObject>();
  for (const object of fixtureEntryContent.objects()) {
    const pathname = `packages/${ids.packageRecord}/entry-content/${object.sha256}.json`;
    const bytes = Buffer.from(object.canonicalJson, 'utf8');
    privateObjects.set(pathname, Object.freeze({
      bytes,
      metadata: Object.freeze({
        pathname,
        url: `https://private.example/${pathname}`,
        contentType: 'application/json',
        contentDisposition: 'attachment',
        cacheControl: 'private, max-age=3600',
        etag: `etag-${object.sha256.slice(0, 16)}`,
        size: bytes.byteLength,
        uploadedAt: new Date('2026-07-19T00:00:00.000Z'),
      }),
    }));
  }
  if (privateSource) {
    const url = `https://private.example/${privateSource.pathname}`;
    privateObjects.set(privateSource.pathname, Object.freeze({
      bytes: privateSource.bytes,
      metadata: Object.freeze({
        pathname: privateSource.pathname,
        url,
        contentType: 'image/webp',
        contentDisposition: 'attachment',
        cacheControl: 'private, max-age=3600',
        etag: 'publication-asset-source-etag',
        size: privateSource.bytes.byteLength,
        uploadedAt: new Date('2026-07-19T00:00:00.000Z'),
      }),
    }));
  }
  const publicStore: WorkshopBlobStorePort<'public'> = Object.freeze({
    access: 'public',
    async get(pathname) {
      const object = publicObjects.get(pathname);
      return object ? { stream: stream(object.bytes), metadata: object.metadata } : null;
    },
    async head(pathname) {
      return publicObjects.get(pathname)?.metadata ?? null;
    },
    async put(input) {
      const bytes = bodyBytes(input.body);
      const url = `${publicOrigin}/${input.pathname}`;
      const metadata = Object.freeze({
        pathname: input.pathname,
        url,
        downloadUrl: getDownloadUrl(url),
        contentType: input.contentType,
        contentDisposition: 'attachment',
        cacheControl: `public, max-age=${input.cacheControlMaxAge}`,
        etag: `etag-${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}`,
        size: bytes.byteLength,
        uploadedAt: new Date(),
      }) satisfies WorkshopBlobMetadata<'public'>;
      publicObjects.set(input.pathname, Object.freeze({ bytes, metadata }));
      return Object.freeze({
        pathname: input.pathname,
        url,
        downloadUrl: metadata.downloadUrl,
        contentType: input.contentType,
        contentDisposition: metadata.contentDisposition,
        etag: metadata.etag,
      });
    },
    async delete(pathname, options) {
      const current = publicObjects.get(pathname);
      if (current && options?.ifMatch === current.metadata.etag) {
        publicObjects.delete(pathname);
      }
    },
  });
  const privateStore: WorkshopBlobStorePort<'private'> = Object.freeze({
    access: 'private',
    async get(pathname) {
      const object = privateObjects.get(pathname);
      return object ? { stream: stream(object.bytes), metadata: object.metadata } : null;
    },
    async head(pathname) {
      return privateObjects.get(pathname)?.metadata ?? null;
    },
    async put(input) {
      onPrivatePut?.();
      const bytes = bodyBytes(input.body);
      const url = `https://account.r2.cloudflarestorage.com/daoyuan-workshop-preview-private/${input.pathname}`;
      const metadata = Object.freeze({
        pathname: input.pathname,
        url,
        contentType: input.contentType,
        contentDisposition: 'attachment',
        cacheControl: `private, max-age=${input.cacheControlMaxAge}`,
        etag: `etag-${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}`,
        size: bytes.byteLength,
        uploadedAt: new Date(),
      }) satisfies WorkshopBlobMetadata<'private'>;
      privateObjects.set(input.pathname, Object.freeze({ bytes, metadata }));
      return Object.freeze({
        pathname: input.pathname,
        url,
        contentType: input.contentType,
        contentDisposition: metadata.contentDisposition,
        etag: metadata.etag,
      });
    },
    async delete(pathname, options) {
      const current = privateObjects.get(pathname);
      if (current && options?.ifMatch === current.metadata.etag) {
        privateObjects.delete(pathname);
      }
    },
  });
  return Object.freeze({
    environment: 'preview',
    publicStore,
    privateStore,
  });
}

let testDatabase: WorkshopPGliteTestDatabase;

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((database) => database.transaction(operation));
}

/**
 * Active private objects for the fixture's Regex/script resources, written
 * the way an attached upload leaves them. Release finalization then records
 * its own references through the counting trigger.
 */
async function seedFixtureEntryContentObjects(database: typeof testDatabase.database): Promise<void> {
  for (const [index, object] of fixtureEntryContent.objects().entries()) {
    const uploadIntentId = `01890d57-02d8-7cc1-98a1-${(0xe000 + index).toString(16).padStart(12, '0')}`;
    const kind = object.resource.type === 'regex' ? 'regex_entry' : 'script_entry';
    const entryId = Object.entries(draft.entries).find(([, entry]) => entry.type === object.resource.type)![0];
    await database.query(`
      insert into workshop_image_upload_intents (
        upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
        environment, resource_kind, state, declared_byte_length, declared_media_type, reserved_bytes,
        private_object_id, resolved_private_object_id, upload_deadline_at, ready_at,
        attachment_fingerprint, attached_entry_id, attached_draft_revision, attached_at,
        quota_released_at, created_at, updated_at
      ) values (
        $1, $1, $2, $3, $4, 'preview', $5, 'attached', $6, 'application/json', 0,
        $7, $7, '2026-07-19T00:03:00.000Z', '2026-07-19T00:01:00.000Z',
        $8, $9, 1, '2026-07-19T00:02:00.000Z',
        '2026-07-19T00:01:00.000Z', '2026-07-19T00:00:00.000Z', '2026-07-19T00:02:00.000Z'
      )
    `, [
      uploadIntentId, ids.profile, ids.packageRecord, ids.draft, kind, object.source.byteLength,
      object.source.privateObjectId, 'e'.repeat(64), entryId.slice('entry_'.length),
    ]);
    const pathname = `packages/${ids.packageRecord}/entry-content/${object.sha256}.json`;
    await database.query(`
      insert into workshop_private_image_objects (
        private_object_id, source_upload_intent_id, owner_profile_id, package_record_id,
        environment, resource_kind, state, pathname, blob_url, blob_id, sha256, mime_type,
        normalizer_version, byte_length, entry_content_version, etag, reference_count, unreferenced_at,
        created_at, updated_at
      ) values (
        $1, $2, $3, $4, 'preview', $5, 'active', $6, $7, $8, $9, 'application/json',
        'entry-content-canonical-json-v1', $10, $11, $12, 0, '2026-07-19T00:02:00.000Z',
        '2026-07-19T00:01:00.000Z', '2026-07-19T00:02:00.000Z'
      )
    `, [
      object.source.privateObjectId, uploadIntentId, ids.profile, ids.packageRecord, kind, pathname,
      `https://private.example/${pathname}`, object.source.blobId, object.sha256, object.source.byteLength,
      object.resource.contentVersion, `etag-${object.sha256.slice(0, 16)}`,
    ]);
    await database.query(`
      update workshop_profile_usage
      set unpublished_private_blob_bytes = unpublished_private_blob_bytes + $1
      where profile_id = $2
    `, [object.source.byteLength, ids.profile]);
  }
}

async function seedApprovedPublication(): Promise<void> {
  const database = testDatabase.database;
  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name, public_display_name,
        public_projection_changed_at, identity_snapshot_observed_at,
        created_at, updated_at
      ) values (
        $1, $2, $3, 'publisher', 'Publisher', 'Publisher',
        '2026-07-19T00:00:00Z', '2026-07-19T00:00:00Z',
        '2026-07-19T00:00:00Z', '2026-07-19T00:00:00Z'
      )
    `, [ids.profile, `dsk_v1_${'d'.repeat(64)}`, publisherId]);
    await database.query(`
      insert into workshop_profile_usage (profile_id, unpublished_content_bytes)
      values ($1, $2)
    `, [ids.profile, canonicalBytes(submissionEnvelope)]);
    await database.query(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id,
        created_by_profile_id
      ) values ($1, 'mod', 'snow', $2, $3, $2)
    `, [ids.packageRecord, ids.profile, publisherId]);
    await database.query(`
      insert into workshop_package_version_workflows (
        work_item_id, package_record_id, status, created_by_profile_id
      ) values ($1, $2, 'approved', $3)
    `, [ids.workItem, ids.packageRecord, ids.profile]);
    await database.query(`
      insert into workshop_authoring_drafts (
        draft_id, work_item_id, content_envelope, content_hash, payload_bytes,
        base_content_hash, base_payload_bytes, created_by_profile_id,
        updated_by_profile_id, frozen_at
      ) values ($1, $2, $3::jsonb, $4, $5, $4, $5, $6, $6, statement_timestamp())
    `, [
      ids.draft,
      ids.workItem,
      JSON.stringify(storedDraftEnvelope),
      canonicalHash(storedDraftEnvelope),
      canonicalBytes(storedDraftEnvelope),
      ids.profile,
    ]);
    for (const entryIdentity of [ids.entry, ids.regexEntry, ids.scriptEntry, ids.secondScriptEntry]) {
      await database.query(`
        insert into workshop_package_entry_identities (entry_id, package_record_id)
        values ($1, $2)
      `, [entryIdentity, ids.packageRecord]);
    }
    await seedFixtureEntryContentObjects(database);
    await database.query(`
      insert into workshop_validation_snapshots (
        snapshot_id, package_record_id, work_item_id, draft_id, revision,
        source_draft_hash, snapshot_hash, content_envelope, payload_bytes,
        created_by_profile_id
      ) values ($1, $2, $3, $4, 0, $5, $6, $7::jsonb, $8, $9)
    `, [
      ids.snapshot,
      ids.packageRecord,
      ids.workItem,
      ids.draft,
      storedSnapshotData.sourceDraftHash,
      snapshotHash,
      JSON.stringify(snapshotEnvelope),
      canonicalBytes(snapshotEnvelope),
      ids.profile,
    ]);
    await database.query(`
      insert into workshop_validation_runs (
        validation_run_id, snapshot_id, ruleset_version, status,
        report_envelope, report_hash, error_count, warning_count, info_count,
        submission_candidate_envelope, submission_content_hash,
        submission_payload_bytes, created_by_profile_id, started_at, completed_at
      ) values (
        $1, $2, $3, 'completed',
        $4::jsonb, $5, 0, 0, 0,
        $6::jsonb, $7, $8, $9, statement_timestamp(), statement_timestamp()
      )
    `, [
      ids.validationRun,
      ids.snapshot,
      rulesetVersion,
      JSON.stringify(reportEnvelope),
      reportHash,
      JSON.stringify(submissionEnvelope),
      contentHash,
      canonicalBytes(submissionEnvelope),
      ids.profile,
    ]);
    await database.query(`
      insert into workshop_submissions (
        submission_id, package_record_id, package_id, work_item_id,
        validation_run_id, content_hash, review_queue_summary_envelope,
        version, submitted_by_profile_id
      ) values (
        $1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9
      )
    `, [
      ids.submission,
      ids.packageRecord,
      packageId,
      ids.workItem,
      ids.validationRun,
      contentHash,
      JSON.stringify({
        schemaVersion: 1,
        data: {
          packageId: submissionEnvelope.data.package.id,
          packageType: submissionEnvelope.data.package.type,
          version: submissionEnvelope.data.package.version,
          displayName: submissionEnvelope.data.package.displayName,
        },
      }),
      draft.version,
      ids.profile,
    ]);
    await database.query(`
      insert into workshop_unpublished_quota_allocations (
        package_record_id, work_item_id, content_owner_profile_id, content_bytes
      ) values ($1, $2, $3, $4)
    `, [
      ids.packageRecord,
      ids.workItem,
      ids.profile,
      canonicalBytes(submissionEnvelope),
    ]);
    await database.query(`
      insert into workshop_package_audit_events (
        event_id, package_record_id, event_type, actor_profile_id,
        details_envelope
      ) values (
        $1, $2, 'submission_review_approved', $3, $4::jsonb
      )
    `, [
      ids.decisionAudit,
      ids.packageRecord,
      ids.profile,
      JSON.stringify({
        schemaVersion: 1,
        data: { decisionId: ids.decision },
      }),
    ]);
    await database.query(`
      insert into workshop_review_decisions (
        decision_id, submission_id, package_record_id, outcome,
        reviewer_profile_id, reviewer_effective_role, details_envelope,
        details_hash, audit_event_id
      ) values (
        $1, $2, $3, 'approved', $4, 'moderator', $5::jsonb, $6, $7
      )
    `, [
      ids.decision,
      ids.submission,
      ids.packageRecord,
      ids.profile,
      JSON.stringify(decisionEnvelope),
      canonicalHash(decisionEnvelope),
      ids.decisionAudit,
    ]);
    await database.query(`
      insert into workshop_release_publications (
        release_publication_id, approval_decision_id, submission_id,
        package_record_id, version, planned_release_id, input_envelope, input_hash
      ) values (
        $1, $2, $3, $4, $5, $6, $7::jsonb, $8
      )
    `, [
      ids.publication,
      ids.decision,
      ids.submission,
      ids.packageRecord,
      draft.version,
      ids.plannedRelease,
      JSON.stringify(buildPlanEnvelope),
      buildPlanHash,
    ]);
    await database.query(`
      insert into workshop_publication_attempts (
        attempt_id, release_publication_id, reason, initiated_by_profile_id
      ) values ($1, $2, 'initial', $3)
    `, [ids.initialAttempt, ids.publication, ids.profile]);
  });
}

async function seedPublicationAsset(
  options: PublicationAssetFactsOptions = {},
): Promise<
  Awaited<ReturnType<typeof publicationAssetFacts>>
> {
  const facts = await publicationAssetFacts(options);
  const database = testDatabase.database;
  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      insert into workshop_image_upload_intents (
        upload_intent_id, client_request_id, owner_profile_id,
        package_record_id, draft_id, environment, state,
        declared_byte_length, declared_media_type, reserved_bytes,
        private_object_id, upload_deadline_at, ready_at,
        attachment_fingerprint, attached_asset_id, attached_draft_revision,
        attached_at, quota_released_at, created_at, updated_at
      ) values (
        $1, $2, $3, $4, $5, 'preview', 'attached',
        $6, 'image/webp', 0, $7,
        '2026-07-19T00:03:00.000Z', '2026-07-19T00:01:00.000Z',
        $8, $9, 1, '2026-07-19T00:02:00.000Z',
        '2026-07-19T00:01:00.000Z', '2026-07-19T00:00:00.000Z',
        '2026-07-19T00:02:00.000Z'
      )
    `, [
      ids.sourceUploadIntent,
      ids.sourceUploadRequest,
      ids.profile,
      ids.packageRecord,
      ids.draft,
      facts.metadata.byteLength,
      ids.privateObject,
      'f'.repeat(64),
      ids.asset,
    ]);
    await database.query(`
      insert into workshop_package_asset_identities (asset_id, package_record_id)
      values ($1, $2)
    `, [ids.asset, ids.packageRecord]);
    await database.query(`
      insert into workshop_private_image_objects (
        private_object_id, source_upload_intent_id, owner_profile_id,
        package_record_id, environment, state, pathname, blob_url, blob_id,
        sha256, mime_type, normalizer_version, width, height, byte_length,
        blur_data_url, etag, reference_count
      ) values (
        $1, $2, $3, $4, 'preview', 'active', $5, $6, $7, $8,
        'image/webp', $9, $10, $11, $12, $13, $14, 1
      )
    `, [
      ids.privateObject,
      ids.sourceUploadIntent,
      ids.profile,
      ids.packageRecord,
      facts.sourcePathname,
      `https://private.example/${facts.sourcePathname}`,
      facts.metadata.blobId,
      facts.metadata.sha256,
      facts.metadata.normalizerVersion,
      facts.metadata.width,
      facts.metadata.height,
      facts.metadata.byteLength,
      facts.metadata.blurDataURL,
      'publication-asset-source-etag',
    ]);
    await database.query(`
      update workshop_authoring_drafts
      set content_envelope = $2::jsonb,
        content_hash = $3,
        payload_bytes = $4,
        base_content_hash = $3,
        base_payload_bytes = $4
      where draft_id = $1
    `, [
      ids.draft,
      JSON.stringify(facts.draftEnvelope),
      facts.sourceDraftHash,
      canonicalBytes(facts.draftEnvelope),
    ]);
    await database.query(`
      update workshop_validation_snapshots
      set source_draft_hash = $2,
        snapshot_hash = $3,
        content_envelope = $4::jsonb,
        payload_bytes = $5
      where snapshot_id = $1
    `, [
      ids.snapshot,
      facts.sourceDraftHash,
      facts.snapshotHash,
      JSON.stringify(facts.snapshotEnvelope),
      canonicalBytes(facts.snapshotEnvelope),
    ]);
    await database.query(`
      update workshop_validation_runs
      set report_envelope = $2::jsonb,
        report_hash = $3,
        submission_candidate_envelope = $4::jsonb,
        submission_content_hash = $5,
        submission_payload_bytes = $6
      where validation_run_id = $1
    `, [
      ids.validationRun,
      JSON.stringify(facts.reportEnvelope),
      facts.reportHash,
      JSON.stringify(facts.submissionEnvelope),
      facts.contentHash,
      canonicalBytes(facts.submissionEnvelope),
    ]);
    await database.query(`
      update workshop_unpublished_quota_allocations
      set content_bytes = $2
      where package_record_id = $1
    `, [
      ids.packageRecord,
      canonicalBytes(facts.submissionEnvelope),
    ]);
    await database.query(`
      update workshop_profile_usage
      set unpublished_content_bytes = $1,
        unpublished_private_blob_bytes = unpublished_private_blob_bytes + $2
      where profile_id = $3
    `, [
      canonicalBytes(facts.submissionEnvelope),
      facts.metadata.byteLength,
      ids.profile,
    ]);
    await database.query(`
      update workshop_submissions
      set content_hash = $2
      where submission_id = $1
    `, [ids.submission, facts.contentHash]);
    await database.query(`
      update workshop_release_publications
      set input_envelope = $2::jsonb,
        input_hash = $3
      where release_publication_id = $1
    `, [
      ids.publication,
      JSON.stringify(facts.buildPlanEnvelope),
      facts.buildPlanHash,
    ]);
    await database.query(`
      insert into workshop_submission_private_image_references (
        submission_id, asset_id, private_object_id, blob_id
      ) values ($1, $2, $3, $4)
    `, [ids.submission, ids.asset, ids.privateObject, facts.metadata.blobId]);
    await database.query(`
      insert into workshop_unpublished_private_image_allocations (
        package_record_id, private_object_id
      ) values ($1, $2)
    `, [ids.packageRecord, ids.privateObject]);
  });
  return facts;
}

/**
 * One synthetic v1 catalog package: four available releases of forty
 * worldbook entries each, so the padding is as object-dense as a production
 * catalog rather than one large string.
 */
function catalogPaddingPackage(index: number) {
  const entries = Array.from({ length: 40 }, (_, entry) => ({
    entryId: `entry_${publicationFixtureUuid(0x100000 + index * 64 + entry)}`,
    kind: 'worldbook',
    defaultEnabled: true,
  }));
  const digest = (value: string) => createHash('sha256').update(value).digest('hex');
  return {
    availability: 'available',
    id: `mod:${publisherId}.catalog_padding_${index}`,
    type: 'mod',
    releases: ['1.0.0', '1.0.1', '1.0.2', '1.0.3'].map((version) => ({
      availability: 'available',
      version,
      artifactSha256: digest(`catalog-padding-${index}-${version}`),
      blobIds: [0, 1, 2].map((blob) => `sha256:${digest(`catalog-padding-${index}-${version}-${blob}`)}`),
      dependencies: { 'daoyuan.core': '^5.2.0' },
      conflicts: {},
      entries,
    })),
  };
}

type StoredPlanEnvelope = Readonly<{
  data: Readonly<{
    approvalCatalog: Readonly<{
      data: Readonly<{ packages: readonly unknown[] }>;
    }>;
  }>;
}>;

/**
 * Pads the stored plan's frozen approval catalog with synthetic packages until
 * its canonical JSON reaches `minimumApprovalCatalogBytes`, as a production
 * catalog dominates its plan and build. The card manifests are unchanged, so
 * the Draft resolves, and its artifact builds, as before. It rewrites whatever
 * plan is stored, so call it after seedPublicationAsset.
 */
async function seedCatalogHeavyApprovalPlan(
  options: Readonly<{ minimumApprovalCatalogBytes: number }>,
): Promise<Readonly<{ approvalCatalogBytes: number }>> {
  const database = testDatabase.database;
  const { rows: [stored] } = await database.query<{ input_envelope: StoredPlanEnvelope }>(`
    select input_envelope from workshop_release_publications
    where release_publication_id = $1
  `, [ids.publication]);
  if (!stored) throw new Error('The publication fixture has no stored plan');
  const plan = stored.input_envelope;
  const catalog = plan.data.approvalCatalog;
  const packages = [...catalog.data.packages];
  // Canonical array bytes grow by each element and, after the first, a comma.
  let approvalCatalogBytes = canonicalBytes(catalog);
  while (approvalCatalogBytes < options.minimumApprovalCatalogBytes) {
    const padding = catalogPaddingPackage(packages.length);
    approvalCatalogBytes += canonicalBytes(padding) + (packages.length === 0 ? 0 : 1);
    packages.push(padding);
  }
  const approvalCatalog = { ...catalog, data: { ...catalog.data, packages } };
  const planEnvelope = {
    ...plan,
    data: { ...plan.data, approvalCatalog, approvalCatalogHash: canonicalHash(approvalCatalog) },
  };
  const inputHash = canonicalHash(planEnvelope);
  decodePersistedPublicationBuildPlan(planEnvelope, inputHash);
  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      update workshop_release_publications
      set input_envelope = $2::jsonb,
        input_hash = $3
      where release_publication_id = $1
    `, [ids.publication, JSON.stringify(planEnvelope), inputHash]);
  });
  return Object.freeze({ approvalCatalogBytes: canonicalBytes(approvalCatalog) });
}

async function seedRelationTargetRelease(
  version: string,
  identitySeed: number,
): Promise<string> {
  const releaseId = publicationFixtureUuid(identitySeed);
  const releasePublicationId = publicationFixtureUuid(identitySeed + 1);
  const buildId = publicationFixtureUuid(identitySeed + 2);
  const artifactObjectId = publicationFixtureUuid(identitySeed + 8);
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    await testDatabase.database.query(`
      insert into workshop_package_releases (
        release_id, release_publication_id, build_id, package_record_id,
        content_hash, version, display_name, summary, tags, environment,
        manifest_envelope, manifest_hash, manifest_byte_length,
        signature_algorithm, signing_key_id, trust_domain, artifact_object_id,
        published_at, availability_updated_at
      ) values (
        $1, $2, $3, $4, $5, $6, 'Frost', 'A dependency fixture.',
        array['utility']::text[], 'preview',
        '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb,
        $7, 1, 'Ed25519', 'preview-key', 'preview', $8,
        '2026-07-18T00:00:00Z', '2026-07-18T00:00:00Z'
      )
    `, [
      releaseId,
      releasePublicationId,
      buildId,
      relationTargetPackageRecordId,
      '4'.repeat(64),
      version,
      '9'.repeat(64),
      artifactObjectId,
    ]);
  });
  return releaseId;
}

async function seedPackageRelationPublication(): Promise<void> {
  const facts = packageRelationPublicationFacts();
  const database = testDatabase.database;
  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id,
        created_by_profile_id, first_published_at
      ) values ($1, 'mod', 'frost', $2, $3, $2, '2026-07-18T00:00:00Z')
    `, [relationTargetPackageRecordId, ids.profile, publisherId]);
    await database.query(`
      update workshop_validation_snapshots
      set source_draft_hash = $2,
        snapshot_hash = $3,
        content_envelope = $4::jsonb,
        payload_bytes = $5
      where snapshot_id = $1
    `, [
      ids.snapshot,
      facts.sourceDraftHash,
      facts.snapshotHash,
      JSON.stringify(facts.snapshotEnvelope),
      canonicalBytes(facts.snapshotEnvelope),
    ]);
    await database.query(`
      update workshop_validation_runs
      set submission_candidate_envelope = $2::jsonb,
        submission_content_hash = $3,
        submission_payload_bytes = $4
      where validation_run_id = $1
    `, [
      ids.validationRun,
      JSON.stringify(facts.submissionEnvelope),
      facts.contentHash,
      canonicalBytes(facts.submissionEnvelope),
    ]);
    await database.query(`
      update workshop_unpublished_quota_allocations
      set content_bytes = $2
      where package_record_id = $1
    `, [ids.packageRecord, canonicalBytes(facts.submissionEnvelope)]);
    await database.query(`
      update workshop_profile_usage
      set unpublished_content_bytes = $2
      where profile_id = $1
    `, [ids.profile, canonicalBytes(facts.submissionEnvelope)]);
    await database.query(`
      update workshop_submissions set content_hash = $2 where submission_id = $1
    `, [ids.submission, facts.contentHash]);
    await database.query(`
      update workshop_release_publications
      set input_envelope = $2::jsonb,
        input_hash = $3
      where release_publication_id = $1
    `, [
      ids.publication,
      JSON.stringify(facts.buildPlanEnvelope),
      facts.buildPlanHash,
    ]);
  });
  await seedRelationTargetRelease('1.0.0', 0x200);
}

type StoredSharedImageOptions = Readonly<{
  /** Seeds the earlier publication's object, publication and attempt IDs. */
  identitySeed: number;
  version?: string;
  status?: 'written' | 'verified';
  environment?: 'preview' | 'production';
  publicOrigin?: string;
  packageRecordId?: string;
  sha256?: string;
}>;

export type StoredSharedImage = Readonly<{
  objectId: string;
  releasePublicationId: string;
  pathname: string;
  url: string;
  downloadUrl: string;
  etag: string;
}>;

/**
 * The verified object row an earlier publication of the fixture package left
 * after it stored and verified `facts`' image at its package-shared key.
 * Like the other historical release fixtures it is written with replica
 * writes, so the earlier publication's own approval chain is not seeded;
 * only the object row takes part in reuse. Options vary one identity at a
 * time to model an object that must not be reused.
 */
async function seedStoredSharedImage(
  facts: Awaited<ReturnType<typeof publicationAssetFacts>>,
  options: StoredSharedImageOptions,
): Promise<StoredSharedImage> {
  const objectId = publicationFixtureUuid(options.identitySeed);
  const releasePublicationId = publicationFixtureUuid(options.identitySeed + 1);
  const attemptId = publicationFixtureUuid(options.identitySeed + 2);
  const environment = options.environment ?? 'preview';
  const origin = options.publicOrigin ?? publicOrigin;
  const packageRecordId = options.packageRecordId ?? ids.packageRecord;
  const sha256 = options.sha256 ?? facts.metadata.sha256;
  const pathname = buildPackageImageBlobPathname({ packageRecordId, sha256 });
  const url = `${origin}/${pathname}`;
  const stored = Object.freeze({
    objectId,
    releasePublicationId,
    pathname,
    url,
    downloadUrl: getDownloadUrl(url),
    etag: `earlier-release-etag-${options.identitySeed.toString(16)}`,
  });
  const status = options.status ?? 'verified';
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    await testDatabase.database.query(`
      insert into workshop_release_publication_objects (
        object_id, release_publication_id, ordinal, build_plan_hash,
        object_inventory_hash, package_record_id, version, kind, asset_id,
        environment, store, store_identity, public_origin, pathname, blob_id,
        sha256, byte_length, normalizer_version, mime_type, width, height,
        blur_data_url, status, url, download_url, etag, content_type,
        updated_by_attempt_id,
        created_at, written_at, verified_at, updated_at
      ) values (
        $1, $2, 0, $3, $4, $5, $6, 'asset', $7, $8, 'public', $9, $10, $11,
        $12, $13, $14, 'static-lossless-webp-v3', 'image/webp', $15, $16, $17,
        $18, $19, $20, $21, 'image/webp', $22,
        '2026-07-18T00:00:00Z', '2026-07-18T00:01:00Z', $23, '2026-07-18T00:02:00Z'
      )
    `, [
      objectId, releasePublicationId, 'a'.repeat(64), 'b'.repeat(64), packageRecordId,
      options.version ?? '0.9.0', ids.asset, environment,
      publicStoreIdentityForEnvironment(environment), origin, pathname,
      `sha256:${sha256}`, sha256, facts.metadata.byteLength,
      facts.metadata.width, facts.metadata.height, facts.metadata.blurDataURL,
      status, stored.url, stored.downloadUrl, stored.etag, attemptId,
      status === 'verified' ? '2026-07-18T00:02:00Z' : null,
    ]);
  });
  return stored;
}

/**
 * Stands in for the Registry participant of release finalization: records the
 * succeeded release request and verified ReleaseDocument it would leave, which
 * the Submission private-image guard requires before a released Submission
 * drops its private image references. Called inside the finalization
 * transaction, with only these two writes bypassing triggers.
 */
async function recordRegistryReleaseHandoff(
  transaction: WorkshopDatabaseTransaction,
  release: Readonly<{
    releasePublicationId: string;
    releaseId: string;
    sourceLineage: Readonly<{ version: string }>;
  }>,
): Promise<null> {
  const source = {
    schemaVersion: 1,
    data: {
      kind: 'release_published',
      releasePublicationId: release.releasePublicationId,
      plannedReleaseId: release.releaseId,
      package: { packageRecordId: ids.packageRecord, packageId },
    },
  };
  const pathname = `packages/${ids.packageRecord}/releases/${release.sourceLineage.version}/release-document.json`;
  await transaction.execute(sql.raw('set session_replication_role = replica'));
  try {
    await transaction.execute(sql`
      insert into workshop_registry_publication_requests (
        request_id, environment, trust_domain, kind, idempotency_key,
        package_record_id, release_publication_id, planned_release_id,
        source_availability_revision, source_changed_at, source_envelope, source_hash,
        status, allocated_generation, completed_at
      ) values (
        ${publicationFixtureUuid(0x9a0)}, 'preview', 'preview', 'release_published',
        ${`release:${release.releaseId}`}, ${ids.packageRecord}, ${release.releasePublicationId},
        ${release.releaseId}, 0, statement_timestamp(), ${JSON.stringify(source)}::jsonb,
        ${canonicalHash(source)}, 'succeeded', 1, statement_timestamp()
      )
    `);
    await transaction.execute(sql`
      insert into workshop_registry_objects (
        object_id, environment, trust_domain, store_identity, kind,
        release_publication_id, planned_release_id, pathname,
        canonical_sha256, canonical_byte_length, representation_sha256,
        representation_byte_length, media_type, status, url, etag, written_at, verified_at
      ) values (
        ${publicationFixtureUuid(0x9a1)}, 'preview', 'preview', 'workshop-preview-blob-public',
        'release_document', ${release.releasePublicationId}, ${release.releaseId}, ${pathname},
        ${'d'.repeat(64)}, 128, ${'d'.repeat(64)}, 128, 'application/json', 'verified',
        ${`${publicOrigin}/${pathname}`}, 'registry-release-document-etag',
        statement_timestamp(), statement_timestamp()
      )
    `);
  } finally {
    await transaction.execute(sql.raw('set session_replication_role = origin'));
  }
  return null;
}

/**
 * Stands in for Registry's side of the handoff stage: a publication counts as
 * handed off once `accept` names it.
 */
function createRegistryHandoffFake() {
  const requestIds = new Map<string, string>();
  const handoff: PublicationRegistryHandoff = Object.freeze({
    notHandedOff: (_transaction, releasePublicationId) => notInArray(
      releasePublicationId,
      [...requestIds.keys()],
    ),
    readRequestId: async (_transaction, releasePublicationId) => requestIds.get(releasePublicationId) ?? null,
  });
  return Object.freeze({
    handoff,
    accept(releasePublicationId: string, requestId: string) {
      requestIds.set(releasePublicationId, requestId);
    },
  });
}

/**
 * A Registry that has accepted no publication. Pass it by name only where no
 * Registry request can exist; suites that commit Registry requests pass
 * Registry's own handoff.
 */
const registryWithoutHandoff = createRegistryHandoffFake().handoff;

type StepServiceOptions = Readonly<{
  generatedObjectIds?: readonly string[];
  privateSource?: Readonly<{ pathname: string; bytes: Buffer }>;
  onPrivatePut?: () => void;
  onCryptoResolve?: () => void;
  runTransaction?: typeof inTransaction;
}> & (
  /** The Registry handoff the step service's Publication persistence reads. */
  | Readonly<{ registryHandoff: PublicationRegistryHandoff; persistence?: never }>
  /** A persistence already bound to its Registry handoff. */
  | Readonly<{ persistence: ReturnType<typeof createDrizzleWorkshopPublicationPersistence>; registryHandoff?: never }>
);

/**
 * Real Publication step service plus its in-memory Blob platform and manifest
 * verifier, so end-to-end tests can read back and independently verify the
 * exact artifact bytes the service published.
 */
function createObservableStepService(options: StepServiceOptions) {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const manifestSigner = createEd25519DymodManifestSigner({
    trustDomain: 'preview',
    keyId: signingKeyId,
    privateKey,
  });
  const signatureVerifier = createEd25519DymodManifestVerifier({
    trustDomain: 'preview',
    keyIds: [signingKeyId],
    getPublicKey: (keyId) => keyId === signingKeyId ? publicKey : undefined,
  });
  const generatedIds = [...(options.generatedObjectIds ?? [ids.artifactObject, ids.build])];
  const blobPlatform = createBlobPlatform(options.privateSource, options.onPrivatePut);
  const services = createWorkshopPublicationStepService<WorkshopDatabaseTransaction>({
    persistence: options.persistence ?? createDrizzleWorkshopPublicationPersistence(options.registryHandoff),
    runTransaction: options.runTransaction ?? inTransaction,
    blobPlatform,
    crypto: { resolve: () => {
      options.onCryptoResolve?.();
      return { manifestSigner, signatureVerifier };
    } },
    // Node tests verify frozen bytes with the Sharp reference verifier;
    // Workers verify them through the Images binding.
    verifyImage: verifyNormalizedPublicationImage,
    generateId: () => {
      const id = generatedIds.shift();
      if (!id) throw new Error('Publication integration ID sequence exhausted');
      return id;
    },
  });
  return Object.freeze({ services, blobPlatform, signatureVerifier, signingKeyId, publicKey });
}

function createStepService(
  registryHandoff: PublicationRegistryHandoff,
  generatedObjectIds: readonly string[] = [ids.artifactObject, ids.build],
  privateSource?: Readonly<{ pathname: string; bytes: Buffer }>,
  onPrivatePut?: () => void,
  onCryptoResolve?: () => void,
  runTransaction: typeof inTransaction = inTransaction,
) {
  return createObservableStepService({
    registryHandoff,
    generatedObjectIds,
    privateSource,
    onPrivatePut,
    onCryptoResolve,
    runTransaction,
  }).services;
}

function initialPublicationAddress() {
  return {
    releasePublicationId: ids.publication,
    attemptId: ids.initialAttempt,
  };
}

const sealRecordCaptured = new Error('Publication seal record captured before writing');

/** Runs the real zero-image build up to its seal and returns the unwritten record. */
async function captureZeroImageSealRecord(): Promise<SealPublicationBuildRecord> {
  const persistence = createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff);
  let captured: SealPublicationBuildRecord | undefined;
  const { services } = createObservableStepService({
    persistence: {
      ...persistence,
      sealBuild: (_transaction, record) => {
        captured = record;
        return Promise.reject(sealRecordCaptured);
      },
    },
  });
  await services.registerAndClaimAttempt(initialPublicationAddress());
  await expect(services.buildAndPublishArtifact(initialPublicationAddress()))
    .rejects.toBe(sealRecordCaptured);
  if (!captured) throw new Error('Expected the build to reach its seal');
  return captured;
}

const maximumInventoryAssetIds = Array.from(
  { length: 100 },
  (_, index) => publicationFixtureUuid(0x6000 + index),
);

async function seedMaximumInventoryAssetIdentities(): Promise<void> {
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    await testDatabase.database.query(`
      insert into workshop_package_asset_identities (asset_id, package_record_id)
      select asset_id, $2 from unnest($1::uuid[]) asset_id
    `, [maximumInventoryAssetIds, ids.packageRecord]);
  });
}

/** Extends a captured zero-image record to the 100-image archive limit. */
function withMaximumAssetInventory(
  record: SealPublicationBuildRecord,
): SealPublicationBuildRecord {
  const lineage = record.build.data.buildPlan.data.sourceLineage;
  const artifact = record.objects.find(({ object }) => object.kind === 'artifact');
  if (!artifact || record.objects.length !== 1) throw new Error('Expected a zero-image record');
  const assets = maximumInventoryAssetIds.map((assetId, ordinal) => {
    const sha256 = createHash('sha256').update(`publication-inventory-asset-${ordinal}`).digest('hex');
    return {
      objectId: publicationFixtureUuid(0x5000 + ordinal),
      ordinal,
      pathname: buildPackageImageBlobPathname({
        packageRecordId: lineage.packageRecordId,
        sha256,
      }),
      object: {
        kind: 'asset',
        assetId: `asset_${assetId}`,
        normalizerVersion: 'static-lossless-webp-v3',
        blobId: `sha256:${sha256}`,
        sha256,
        mimeType: 'image/webp',
        width: 16 + ordinal,
        height: 9 + ordinal,
        byteLength: 1024 + ordinal,
        blurDataURL: 'data:image/webp;base64,UklGRg==',
      },
    } satisfies SealPublicationBuildRecord['objects'][number];
  });
  const objects = [...assets, { ...artifact, ordinal: assets.length }];
  const objectInventoryHash = publicationCanonicalIdentity({
    schemaVersion: 1,
    releasePublicationId: lineage.releasePublicationId,
    buildPlanHash: record.build.data.buildPlanHash,
    objects: objects.map(({ ordinal, pathname, object }) => ({ ordinal, pathname, object })),
  }).sha256;
  const persisted = record.build.envelope as { schemaVersion: number; data: Record<string, unknown> };
  const envelope = {
    ...persisted,
    data: {
      ...persisted.data,
      objectInventoryHash,
      assetObjectIds: assets.map(({ objectId }) => objectId).sort(),
    },
  };
  const hash = publicationCanonicalIdentity(envelope).sha256;
  return {
    ...record,
    objectInventoryHash,
    objects,
    build: { data: decodePersistedPublicationBuild(envelope, hash).data, envelope, hash },
  };
}

async function readPublicationStatus(releasePublicationId: string) {
  const result = await inTransaction((transaction) => (
    createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff).readStatus(
      transaction,
      releasePublicationId,
    )
  ));
  if (!result.ok) {
    throw new TypeError(`Publication status read failed: ${result.code}`);
  }
  return result.value;
}

function readPublicationOperations() {
  return inTransaction(transaction => (
    createDrizzleWorkshopPublicationPersistence(registryWithoutHandoff).listOperations(transaction, {
      allowedPackageTypes: ['mod'],
      query: { packageType: 'all', cursor: null, limit: 1 },
    })
  ));
}

async function publishPreparedAssets(
  services: ReturnType<typeof createStepService>,
  fence: Parameters<
    typeof services.listUnverifiedAssetObjectIds
  >[0],
): Promise<Readonly<{ verifiedCount: number }>> {
  const work = await services.listUnverifiedAssetObjectIds(fence);
  for (const objectId of work.objectIds) {
    await services.publishAsset(fence, objectId);
  }
  return Object.freeze({ verifiedCount: work.objectIds.length });
}

const actor: WorkshopActor = {
  profileId: ids.profile,
  publisherId,
  status: 'active',
  roles: ['moderator'],
};

export async function openPublicationDatabase(): Promise<void> {
  testDatabase = await createWorkshopPGliteTestDatabase();
  await seedApprovedPublication();
}

export async function closePublicationDatabase(): Promise<void> {
  await testDatabase.close();
}

/** Private bytes of the fixture's Regex/script objects, charged to their uploader. */
const fixtureEntryContentBytes = (): number => fixtureEntryContent.objects()
  .reduce((total, object) => total + object.source.byteLength, 0);

export {
  testDatabase,
  fixtureEntryContentBytes,
  seedPublicationAsset,
  seedCatalogHeavyApprovalPlan,
  seedStoredSharedImage,
  recordRegistryReleaseHandoff,
  createRegistryHandoffFake,
  registryWithoutHandoff,
  createStepService,
  createObservableStepService,
  ids,
  initialPublicationAddress,
  publishPreparedAssets,
  readPublicationStatus,
  inTransaction,
  captureZeroImageSealRecord,
  seedMaximumInventoryAssetIdentities,
  withMaximumAssetInventory,
  packageId,
  seedRelationTargetRelease,
  publicationFixtureUuid,
  buildPlan,
  publicOrigin,
  canonicalHash,
  canonicalBytes,
  readPublicationOperations,
  buildPlanEnvelope,
  draft,
  entryId,
  regexEntryId,
  scriptEntryIds,
  relationTargetPackageRecordId,
  seedPackageRelationPublication,
  relationTargetPackageId,
  actor,
  submissionEnvelope,
  sourceLineage,
  buildPlanHash,
  publisherId,
  publicationAssetFacts,
};
