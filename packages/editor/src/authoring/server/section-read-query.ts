import 'server-only';

import { WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE } from '@daoyuan/domain/normalized-image';
import {
  isWorkshopEntryResourceReference,
  materializeWorkshopEntryResource,
  type EntryContentResolver,
  materializeReplacement,
} from '@daoyuan/domain/entry-content/resource';

import {
  WORKSHOP_EDITOR_BASIC_MAX_BYTES,
  WORKSHOP_EDITOR_ENTRY_MAX_BYTES,
  WORKSHOP_EDITOR_README_MAX_BYTES,
  WORKSHOP_EDITOR_RELATIONS_MAX_BYTES,
  WORKSHOP_EDITOR_STYLE_MAX_BYTES,
  workshopAuthoringAssetsReadModelSchemaV1,
  workshopAuthoringEntryListSchemaV3,
  workshopAuthoringEntrySourceSchemaV2,
  type WorkshopAuthoringEntrySource,
  workshopAuthoringStyleListSchemaV1,
  type WorkshopAuthoringAssetDescriptorV1,
  workshopDraftAssetContentVersion,
  type WorkshopAuthoringEditorBasicV1,
  type WorkshopAuthoringEditorRelationsV1,
  type WorkshopAuthoringEntryReadModel,
  type WorkshopAuthoringOpeningPresetsReadModelV1,
  type WorkshopAuthoringReadmeReadModelV1,
  type WorkshopAuthoringStyleReadModelV1,
} from '@daoyuan/editor/authoring/domain';
import {
  requireWorkshopAuthoringOpeningPresetsSize,
  workshopAuthoringCanonicalDocumentByteLength,
  workshopAuthoringTextByteLength,
} from '@daoyuan/editor/domain/section-size';
import {
  draftStylePathSchemaV1,
  type AuthoringDraftData,
} from '@daoyuan/domain/mod-content/draft';
import { entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';
import type {
  AuthoringDraftReadProjection,
  AuthoringDraftReadSelection,
} from '@daoyuan/editor/drafts/draft-read-projection';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import { workshopDraftPrivateImageReferences, workshopPrivateImageObjects } from '@daoyuan/database/workshop/schema';
import { workshopPackageReleaseAssetLineage } from '@daoyuan/database/workshop/schema';
import {
  workshopSubmissionLineage,
  workshopSubmissionPrivateImageReferences,
} from '@daoyuan/database/workshop/schema';
import { decodeFrozenSubmissionAssetEntry } from '@daoyuan/domain/submission/content';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { readRevisionReleaseId } from '@daoyuan/publication/server/publication-evidence';
import { and, eq, inArray, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  authoringReadIntegrityFailure,
  loadAuthoringDraftContext,
  loadAuthoringDraftProjection,
  requireAuthoringDraftProjectionValue as requireProjection,
  type LoadedAuthoringDraftContext,
} from './draft-read-context';
import { type DraftEntryRead, WorkshopAuthoringReadModelError } from './read-model';

function requireSectionBytes(section: string, value: unknown, limit: number): number {
  const byteLength = workshopAuthoringCanonicalDocumentByteLength(value);
  if (byteLength > limit) {
    throw new WorkshopAuthoringReadModelError(
      'AUTHORING_SECTION_TOO_LARGE',
      `Workshop editor ${section} exceeds its safe response limit`,
    );
  }
  return byteLength;
}

function requireTextBytes(section: string, value: string, limit: number): number {
  const byteLength = workshopAuthoringTextByteLength(value);
  if (byteLength > limit) {
    throw new WorkshopAuthoringReadModelError(
      'AUTHORING_SECTION_TOO_LARGE',
      `Workshop editor ${section} exceeds its safe response limit`,
    );
  }
  return byteLength;
}

// Section values arrive decoded from their verified slice or Draft base with
// the Draft's own schemas, which are at least as strict as these read models,
// so section projections assemble the read model without parsing it again.
// Each transport bounds the bytes it emits: the HTTP response encoder and the
// RSC page props.

export function projectAuthoringEditorBasic(
  context: LoadedAuthoringDraftContext,
  basic: Pick<AuthoringDraftData, 'version' | 'displayName' | 'summary' | 'tags'>,
): WorkshopAuthoringEditorBasicV1 {
  requireSectionBytes('basic information', basic, WORKSHOP_EDITOR_BASIC_MAX_BYTES);
  return {
    draftId: context.row.draftId,
    revision: context.row.revision,
    ...basic,
    updatedAt: context.row.draftUpdatedAt.toISOString(),
  };
}

export function projectAuthoringEditorRelations(
  context: LoadedAuthoringDraftContext,
  relations: Pick<AuthoringDraftData, 'dependencies' | 'conflicts'>,
): WorkshopAuthoringEditorRelationsV1 {
  requireSectionBytes('relations', relations, WORKSHOP_EDITOR_RELATIONS_MAX_BYTES);
  return {
    draftId: context.row.draftId,
    revision: context.row.revision,
    ...relations,
  };
}

export function projectAuthoringEntryList(
  context: LoadedAuthoringDraftContext,
  entries: NonNullable<AuthoringDraftReadProjection['entryList']>,
) {
  return workshopAuthoringEntryListSchemaV3.parse({
    draftId: context.row.draftId,
    revision: context.row.revision,
    contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
    entries,
  });
}

export type DraftEntryResolver = (packageRecordId: string) => EntryContentResolver;

export function projectAuthoringEntry(
  context: LoadedAuthoringDraftContext,
  value: NonNullable<AuthoringDraftReadProjection['entry']> | null,
  resolve?: DraftEntryResolver,
): DraftEntryRead | null {
  if (!value) return null;
  const { entryId, entry: stored } = value;
  const { draftId, revision, packageRecordId } = context.row;
  function project(entry: WorkshopAuthoringEntryReadModel['entry']): WorkshopAuthoringEntryReadModel {
    requireSectionBytes('entry', entry, WORKSHOP_EDITOR_ENTRY_MAX_BYTES);
    return { draftId, revision, entryId, contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, entry };
  }
  if (stored.operation === 'replace' && isWorkshopEntryResourceReference(stored)) {
    if (!resolve) return authoringReadIntegrityFailure('Missing patch resolver');
    return () => runPromise(Effect.gen(function* () {
      const resource = yield* awaitPort(resolve(packageRecordId).read(stored.source));
      return project(materializeReplacement(stored, resource));
    }));
  }
  return project(stored);
}

export function projectAuthoringReadme(
  context: LoadedAuthoringDraftContext,
  readme: string | null,
): WorkshopAuthoringReadmeReadModelV1 {
  const byteLength = readme === null
    ? 0
    : requireTextBytes(
        'README',
        readme,
        WORKSHOP_EDITOR_README_MAX_BYTES,
      );
  return {
    draftId: context.row.draftId,
    revision: context.row.revision,
    readme,
    byteLength,
  };
}

export function projectAuthoringStyleList(
  context: LoadedAuthoringDraftContext,
  styles: NonNullable<AuthoringDraftReadProjection['styleList']>,
) {
  return workshopAuthoringStyleListSchemaV1.parse({
    draftId: context.row.draftId,
    revision: context.row.revision,
    styles,
  });
}

export function projectAuthoringStyle(
  context: LoadedAuthoringDraftContext,
  value: NonNullable<AuthoringDraftReadProjection['style']> | null,
): WorkshopAuthoringStyleReadModelV1 | null {
  if (!value) return null;
  const { path, content } = value;
  const byteLength = requireTextBytes(
    'CSS file',
    content,
    WORKSHOP_EDITOR_STYLE_MAX_BYTES,
  );
  return {
    draftId: context.row.draftId,
    revision: context.row.revision,
    path,
    content,
    byteLength,
  };
}

/**
 * The asset IDs the frozen Draft's sealed Submission retained, or null while
 * the Draft is editable. Promotion omits unused images from the Submission,
 * moves only retained references and queues the rest for cleanup, while the
 * frozen Draft keeps its full asset list; reads must not resolve the omitted ones.
 */
const readSubmittedAssetIds = Effect.fn('editor.read-submitted-asset-ids')(function* (
  transaction: WorkshopDatabaseTransaction,
  row: LoadedAuthoringDraftContext['row'],
  draftAssets: AuthoringDraftData['assets'],
): Effect.fn.Return<ReadonlySet<string> | null, unknown> {
  if (row.frozenAt === null) return null;
  if (
    row.submissionId === null
    || row.submissionDraftId !== row.draftId
    || row.submissionRevision !== row.revision
  ) {
    return authoringReadIntegrityFailure('Frozen Workshop Draft is not bound to its Submission');
  }
  // Only the asset members of the sealed content, never its entries.
  const [submission] = yield* awaitPort(transaction.select({
    schemaVersion: sql<unknown>`${workshopSubmissionLineage.contentEnvelope} -> 'schemaVersion'`,
    assets: sql<unknown>`${workshopSubmissionLineage.contentEnvelope} #> '{data,assets}'`,
  }).from(workshopSubmissionLineage).where(and(
    eq(workshopSubmissionLineage.submissionId, row.submissionId),
    eq(workshopSubmissionLineage.workItemId, row.workItemId),
    eq(workshopSubmissionLineage.packageRecordId, row.packageRecordId),
  )));
  if (
    !submission
    || typeof submission.assets !== 'object'
    || submission.assets === null
    || Array.isArray(submission.assets)
  ) {
    return authoringReadIntegrityFailure('Workshop Submission assets are missing');
  }
  const submitted = Object.entries(submission.assets);
  for (const [assetId, entry] of submitted) {
    const decoded = decodeFrozenSubmissionAssetEntry(submission.schemaVersion, entry);
    const draftAsset = Object.hasOwn(draftAssets, assetId)
      ? draftAssets[assetId as keyof typeof draftAssets]
      : undefined;
    if (
      !decoded.ok
      || !draftAsset
      || decoded.asset.label !== draftAsset.label
      || decoded.asset.path !== draftAsset.path
      || decoded.asset.blobId !== draftAsset.blobId
      || decoded.asset.source.kind !== draftAsset.source.kind
    ) {
      return authoringReadIntegrityFailure(
        'Submitted Workshop asset does not match its frozen Draft identity',
      );
    }
  }
  return new Set(submitted.map(([assetId]) => assetId));
});

type AuthoringAssetSelection = (asset: AuthoringDraftData['assets'][string]) => boolean;

const everyAsset: AuthoringAssetSelection = () => true;

const loadAssetDescriptors = Effect.fn('editor.load-asset-descriptors')(function* (
  transaction: WorkshopDatabaseTransaction,
  context: LoadedAuthoringDraftContext,
  draftAssets: AuthoringDraftData['assets'],
  selected: AuthoringAssetSelection,
): Effect.fn.Return<readonly WorkshopAuthoringAssetDescriptorV1[], unknown> {
  const { row } = context;
  if (!Object.values(draftAssets).some(selected)) return [];
  // Submission membership is checked against the complete Draft asset list.
  const submittedAssetIds = yield* readSubmittedAssetIds(transaction, row, draftAssets);
  const assets = Object.entries(draftAssets).filter(([assetId, asset]) => (
    selected(asset) && (submittedAssetIds?.has(assetId) ?? true)
  ));
  if (assets.length === 0) return [];

  const privateObjectIds = assets.flatMap(([, asset]) => (
    asset.source.kind === 'draft_private' ? [asset.source.privateObjectId] : []
  ));
  const assetUuids = assets.map(([assetId]) => assetId.slice('asset_'.length));
  const releaseIds = new Set<string>();
  if (row.workItemReleaseId) releaseIds.add(row.workItemReleaseId);
  // A rejected version's private images leave once its revision publishes them unchanged.
  const revisionReleaseId = row.workflowStatus === 'rejected' && row.submissionId
    ? (yield* readRevisionReleaseId(transaction, {
        packageRecordId: row.packageRecordId,
        submissionId: row.submissionId,
      }))
    : null;
  if (revisionReleaseId) releaseIds.add(revisionReleaseId);
  assets.forEach(([, asset]) => {
    if (asset.source.kind === 'inherited_release') releaseIds.add(asset.source.releaseId);
  });

  const privateRows = privateObjectIds.length === 0 ? [] : (yield* awaitPort(transaction.select({
    privateObjectId: workshopPrivateImageObjects.privateObjectId,
    packageRecordId: workshopPrivateImageObjects.packageRecordId,
    state: workshopPrivateImageObjects.state,
    blobId: workshopPrivateImageObjects.blobId,
    mimeType: workshopPrivateImageObjects.mimeType,
    width: workshopPrivateImageObjects.width,
    height: workshopPrivateImageObjects.height,
    byteLength: workshopPrivateImageObjects.byteLength,
    draftAssetId: workshopDraftPrivateImageReferences.assetId,
    submissionAssetId: workshopSubmissionPrivateImageReferences.assetId,
  }).from(workshopPrivateImageObjects).leftJoin(
    workshopDraftPrivateImageReferences,
    and(
      eq(
        workshopDraftPrivateImageReferences.privateObjectId,
        workshopPrivateImageObjects.privateObjectId,
      ),
      eq(workshopDraftPrivateImageReferences.draftId, row.draftId),
    ),
  ).leftJoin(
    workshopSubmissionPrivateImageReferences,
    and(
      eq(
        workshopSubmissionPrivateImageReferences.privateObjectId,
        workshopPrivateImageObjects.privateObjectId,
      ),
      row.submissionId
        ? eq(workshopSubmissionPrivateImageReferences.submissionId, row.submissionId)
        : sql`false`,
    ),
  ).where(inArray(workshopPrivateImageObjects.privateObjectId, privateObjectIds))));

  const releaseRows = releaseIds.size === 0 ? [] : (yield* awaitPort(transaction.select({
    releaseId: workshopPackageReleaseAssetLineage.releaseId,
    packageRecordId: workshopPackageReleaseAssetLineage.packageRecordId,
    assetId: workshopPackageReleaseAssetLineage.assetId,
    label: workshopPackageReleaseAssetLineage.label,
    virtualPath: workshopPackageReleaseAssetLineage.virtualPath,
    blobId: workshopPackageReleaseAssetLineage.blobId,
    mimeType: workshopPackageReleaseAssetLineage.mimeType,
    width: workshopPackageReleaseAssetLineage.width,
    height: workshopPackageReleaseAssetLineage.height,
    byteLength: workshopPackageReleaseAssetLineage.byteLength,
  }).from(workshopPackageReleaseAssetLineage).where(and(
    inArray(workshopPackageReleaseAssetLineage.releaseId, [...releaseIds]),
    inArray(workshopPackageReleaseAssetLineage.assetId, assetUuids),
  ))));

  const privateById = new Map(privateRows.map((candidate) => [
    candidate.privateObjectId,
    candidate,
  ]));
  const releaseByAddress = new Map(releaseRows.map((candidate) => [
    `${candidate.releaseId}:${candidate.assetId}`,
    candidate,
  ]));

  return assets.map(([assetId, asset]) => {
    const assetUuid = assetId.slice('asset_'.length);
    const published = row.workItemReleaseId
      ? releaseByAddress.get(`${row.workItemReleaseId}:${assetUuid}`)
      : undefined;
    if (published) {
      if (
        row.workflowStatus !== 'published'
        || published.packageRecordId !== row.packageRecordId
        || published.label !== asset.label
        || published.virtualPath !== asset.path
        || published.blobId !== asset.blobId
        || published.mimeType !== WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE
        || published.width === null
        || published.height === null
      ) {
        return authoringReadIntegrityFailure(
          'Published Workshop asset does not match its Draft identity',
        );
      }
      return {
        assetId,
        label: asset.label,
        path: asset.path,
        source: 'published_release' as const,
        mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
        width: published.width,
        height: published.height,
        byteLength: published.byteLength,
        previewTarget: {
          kind: 'draft_asset' as const,
          draftId: row.draftId,
          assetId,
          contentVersion: workshopDraftAssetContentVersion(asset.blobId),
        },
      };
    }

    if (asset.source.kind === 'inherited_release') {
      const inherited = releaseByAddress.get(`${asset.source.releaseId}:${assetUuid}`);
      if (
        asset.source.releaseId !== row.baseReleaseId
        || !inherited
        || inherited.packageRecordId !== row.packageRecordId
        || inherited.blobId !== asset.blobId
        || inherited.mimeType !== WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE
        || inherited.width === null
        || inherited.height === null
      ) {
        return authoringReadIntegrityFailure(
          'Inherited Workshop asset does not match its release source',
        );
      }
      return {
        assetId,
        label: asset.label,
        path: asset.path,
        source: 'inherited_release' as const,
        mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
        width: inherited.width,
        height: inherited.height,
        byteLength: inherited.byteLength,
        previewTarget: {
          kind: 'draft_asset' as const,
          draftId: row.draftId,
          assetId,
          contentVersion: workshopDraftAssetContentVersion(asset.blobId),
        },
      };
    }

    const privateObject = privateById.get(asset.source.privateObjectId);
    const revised = revisionReleaseId
      && privateObject?.draftAssetId !== assetUuid
      && privateObject?.submissionAssetId !== assetUuid
      ? releaseByAddress.get(`${revisionReleaseId}:${assetUuid}`)
      : undefined;
    if (revised) {
      if (
        revised.packageRecordId !== row.packageRecordId
        || revised.blobId !== asset.blobId
        || revised.mimeType !== WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE
        || revised.width === null
        || revised.height === null
      ) {
        return authoringReadIntegrityFailure(
          'Revised Workshop asset does not match its rejected Draft identity',
        );
      }
      return {
        assetId,
        label: asset.label,
        path: asset.path,
        source: 'draft_private' as const,
        mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
        width: revised.width,
        height: revised.height,
        byteLength: revised.byteLength,
        previewTarget: {
          kind: 'draft_asset' as const,
          draftId: row.draftId,
          assetId,
          contentVersion: workshopDraftAssetContentVersion(asset.blobId),
        },
      };
    }
    if (
      !privateObject
      || privateObject.packageRecordId !== row.packageRecordId
      || privateObject.state !== 'active'
      || privateObject.blobId !== asset.blobId
      || privateObject.mimeType !== WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE
      || privateObject.width === null
      || privateObject.height === null
      || (
        privateObject.draftAssetId !== assetUuid
        && privateObject.submissionAssetId !== assetUuid
      )
    ) {
      return authoringReadIntegrityFailure(
        'Private Workshop asset does not match its persisted reference',
      );
    }
    return {
      assetId,
      label: asset.label,
      path: asset.path,
      source: 'draft_private' as const,
      mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      width: privateObject.width,
      height: privateObject.height,
      byteLength: privateObject.byteLength,
      previewTarget: {
        kind: 'draft_asset' as const,
        draftId: row.draftId,
        assetId,
        contentVersion: workshopDraftAssetContentVersion(asset.blobId),
      },
    };
  }).sort((left, right) => left.path.localeCompare(right.path));
});

/** The descriptors of the Draft's images, or only of those `selected` accepts. */
export const projectAuthoringAssets = Effect.fn('editor.project-authoring-assets')(function* (
  transaction: WorkshopDatabaseTransaction,
  context: LoadedAuthoringDraftContext,
  assets: AuthoringDraftData['assets'],
  selected: AuthoringAssetSelection = everyAsset,
) {
  // Descriptors join relational image rows, so this projection keeps its parse.
  return workshopAuthoringAssetsReadModelSchemaV1.parse({
    draftId: context.row.draftId,
    revision: context.row.revision,
    assets: (yield* loadAssetDescriptors(transaction, context, assets, selected)),
  });
});

const withDraftContext = Effect.fn('editor.with-draft-context')(function* <Result>(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
  selection: AuthoringDraftReadSelection,
  project: (
    context: LoadedAuthoringDraftContext,
    projection: AuthoringDraftReadProjection,
  ) => Result,
): Effect.fn.Return<Result | null, unknown> {
  const context = yield* loadAuthoringDraftContext(transaction, actor, draftId);
  if (!context) return null;
  return project(context, yield* loadAuthoringDraftProjection(transaction, context, selection));
});

export const readAuthoringEditorBasic = (
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
) => runPromise(withDraftContext(transaction, actor, draftId, { fixed: ['basic'] }, (context, content) => (
  projectAuthoringEditorBasic(context, requireProjection(content.basic))
)));

export const readAuthoringEditorRelations = (
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
) => runPromise(withDraftContext(transaction, actor, draftId, { fixed: ['relations'] }, (context, content) => (
  projectAuthoringEditorRelations(context, requireProjection(content.relations))
)));

export const readAuthoringEntryList = (
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
) => runPromise(withDraftContext(transaction, actor, draftId, { entryList: true }, (context, content) => (
  projectAuthoringEntryList(context, requireProjection(content.entryList))
)));

export function readAuthoringEntry(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  address: Readonly<{ draftId: string; entryId: string }>,
  resolve?: DraftEntryResolver,
) {
  return runPromise(withDraftContext(
    transaction,
    actor,
    address.draftId,
    { entryId: entryIdSchema.parse(address.entryId) },
    (context, content) => projectAuthoringEntry(context, requireProjection(content.entry), resolve),
  ));
}

export const readAuthoringReadme = (
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
) => runPromise(withDraftContext(transaction, actor, draftId, { fixed: ['readme'] }, (context, content) => (
  projectAuthoringReadme(context, requireProjection(content.readme))
)));

export const readAuthoringStyleList = (
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
) => runPromise(withDraftContext(transaction, actor, draftId, { styleList: true }, (context, content) => (
  projectAuthoringStyleList(context, requireProjection(content.styleList))
)));

export function readAuthoringStyle(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  address: Readonly<{ draftId: string; path: string }>,
) {
  return runPromise(Effect.gen(function* () {
    return yield* withDraftContext(
      transaction,
      actor,
      address.draftId,
      { stylePath: draftStylePathSchemaV1.parse(address.path) },
      (context, content) => projectAuthoringStyle(context, requireProjection(content.style)),
    );
  }));
}

export function readAuthoringAssets(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
) {
  return runPromise(Effect.gen(function* () {
    const projected = yield* withDraftContext(transaction, actor, draftId, { fixed: ['assets'] }, (context, content) => (
      projectAuthoringAssets(transaction, context, requireProjection(content.assets))
    ));
    return projected === null ? null : yield* projected;
  }));
}

export function projectAuthoringOpeningPresets(
  context: LoadedAuthoringDraftContext,
  value: NonNullable<AuthoringDraftReadProjection['openingPresets']>,
): WorkshopAuthoringOpeningPresetsReadModelV1 {
  requireWorkshopAuthoringOpeningPresetsSize(value);
  return { draftId: context.row.draftId, revision: context.row.revision, ...value };
}
export const readAuthoringOpeningPresets = (
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
) => runPromise(withDraftContext(transaction, actor, draftId, { fixed: ['opening_presets'] }, (context, content) => (
  projectAuthoringOpeningPresets(context, requireProjection(content.openingPresets))
)));

/**
 * The reference of one Regex/script entry, read from its section without any
 * resource. The caller resolves the resource after this read transaction.
 */
export function readAuthoringEntryResourceReference(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  address: Readonly<{ draftId: string; entryId: string }>,
) {
  return runPromise(Effect.gen(function* () {
    return yield* withDraftContext(
      transaction,
      actor,
      address.draftId,
      { entryId: entryIdSchema.parse(address.entryId) },
      (context, content) => {
        const value = requireProjection(content.entry);
        if (!value || value.entry.operation !== 'add' || !isWorkshopEntryResourceReference(value.entry)) return null;
        return Object.freeze({
          draftId: context.row.draftId,
          revision: context.row.revision,
          packageRecordId: context.row.packageRecordId,
          entryId: value.entryId,
          reference: value.entry,
        });
      },
    );
  }));
}

/** The readonly materialized source of a reference read above. */
export function materializeAuthoringEntrySource(
  read: NonNullable<Awaited<ReturnType<typeof readAuthoringEntryResourceReference>>>,
  resolver: EntryContentResolver,
): Promise<WorkshopAuthoringEntrySource> {
  return runPromise(Effect.gen(function* () {
    const resource = yield* awaitPort(resolver.read(read.reference.source));
    return workshopAuthoringEntrySourceSchemaV2.parse({
      draftId: read.draftId,
      revision: read.revision,
      entryId: read.entryId,
      contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
      entry: materializeWorkshopEntryResource(
        read.reference,
        resource,
        CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
      ),
    });
  }));
}
