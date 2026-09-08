import 'server-only';

import {
  workshopAuthoringOpeningPresetsReadModelSchemaV1,
  WORKSHOP_EDITOR_BASIC_MAX_BYTES,
  WORKSHOP_EDITOR_ENTRY_MAX_BYTES,
  WORKSHOP_EDITOR_README_MAX_BYTES,
  WORKSHOP_EDITOR_RELATIONS_MAX_BYTES,
  WORKSHOP_EDITOR_STYLE_MAX_BYTES,
  workshopAuthoringAssetsReadModelSchemaV1,
  workshopAuthoringEditorBasicSchemaV1,
  workshopAuthoringEditorRelationsSchemaV1,
  workshopAuthoringEntryListSchemaV1,
  workshopAuthoringEntryReadModelSchemaV1,
  workshopAuthoringReadmeReadModelSchemaV1,
  workshopAuthoringStyleListSchemaV1,
  workshopAuthoringStyleReadModelSchemaV1,
  type WorkshopAuthoringAssetDescriptorV1,
} from '@/modules/authoring/domain/editor-read-model';
import { workshopDraftAssetContentVersion } from '@/modules/authoring/domain/contracts';
import {
  requireWorkshopAuthoringOpeningPresetsSize,
  workshopAuthoringCanonicalDocumentByteLength,
  workshopAuthoringTextByteLength,
} from '@/modules/authoring/domain/section-size';
import {
  draftStylePathSchemaV1,
  type AuthoringDraftDataV2,
  type DraftEntryV1,
} from '@/modules/content/domain/draft';
import { projectDraftEntryPlatformIdentity } from '@/modules/content/domain/draft-entry-identity';
import { entryIdSchema } from '@/modules/content/domain/primitives';
import type { WorkshopActor } from '@/modules/identity/domain/contracts';
import { workshopDraftPrivateImageReferences, workshopPrivateImageObjects } from '@/platform/database/schema/blobs';
import { workshopPackageReleaseAssetLineage } from '@/platform/database/schema/projections';
import { workshopSubmissionPrivateImageReferences } from '@/platform/database/schema/validation';
import type { WorkshopDatabaseTransaction } from '@/platform/database/server/client';
import { and, eq, inArray, sql } from 'drizzle-orm';

import {
  authoringReadIntegrityFailure,
  boundedAuthoringResponse,
  loadAuthoringDraftContext,
  type LoadedAuthoringDraftContext,
} from './draft-read-context';
import { WorkshopAuthoringReadModelError } from './read-model';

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

function entryLabel(entry: DraftEntryV1): string {
  const label = entry.type === 'regex'
    ? entry.content.scriptName
    : entry.content.displayName;
  return Array.from(label).slice(0, 120).join('');
}

function orderedEntries(draft: AuthoringDraftDataV2) {
  return [
    ...draft.ordering.worldbookOrder,
    ...draft.ordering.regexOrder,
  ].map((entryId, order) => {
    const entry = draft.entries[entryId];
    if (!entry) {
      return authoringReadIntegrityFailure(
        'Workshop Draft ordering references a missing entry',
      );
    }
    const identity = projectDraftEntryPlatformIdentity(entry);
    return {
      entryId,
      type: entry.type,
      localId: identity.localId,
      label: entryLabel(entry),
      order,
    };
  });
}

export function projectAuthoringEditorBasic(context: LoadedAuthoringDraftContext) {
  const basic = {
    version: context.draft.version,
    displayName: context.draft.displayName,
    summary: context.draft.summary,
    tags: context.draft.tags,
  };
  requireSectionBytes('basic information', basic, WORKSHOP_EDITOR_BASIC_MAX_BYTES);
  return boundedAuthoringResponse(
    'basic information',
    workshopAuthoringEditorBasicSchemaV1.parse({
      draftId: context.row.draftId,
      revision: context.row.revision,
      ...basic,
      updatedAt: context.row.draftUpdatedAt.toISOString(),
    }),
  );
}

export function projectAuthoringEditorRelations(context: LoadedAuthoringDraftContext) {
  const relations = {
    dependencies: context.draft.dependencies,
    conflicts: context.draft.conflicts,
  };
  requireSectionBytes('relations', relations, WORKSHOP_EDITOR_RELATIONS_MAX_BYTES);
  return boundedAuthoringResponse(
    'relations',
    workshopAuthoringEditorRelationsSchemaV1.parse({
      draftId: context.row.draftId,
      revision: context.row.revision,
      ...relations,
    }),
  );
}

export function projectAuthoringEntryList(context: LoadedAuthoringDraftContext) {
  return boundedAuthoringResponse(
    'entry list',
    workshopAuthoringEntryListSchemaV1.parse({
      draftId: context.row.draftId,
      revision: context.row.revision,
      entries: orderedEntries(context.draft),
    }),
  );
}

export function projectAuthoringEntry(
  context: LoadedAuthoringDraftContext,
  rawEntryId: string,
) {
  const entryId = entryIdSchema.parse(rawEntryId);
  const entry = context.draft.entries[entryId];
  if (!entry) return null;
  requireSectionBytes('entry', entry, WORKSHOP_EDITOR_ENTRY_MAX_BYTES);
  return boundedAuthoringResponse(
    'entry',
    workshopAuthoringEntryReadModelSchemaV1.parse({
      draftId: context.row.draftId,
      revision: context.row.revision,
      entryId,
      entry,
    }),
  );
}

export function projectAuthoringReadme(context: LoadedAuthoringDraftContext) {
  const byteLength = context.draft.readme === null
    ? 0
    : requireTextBytes(
        'README',
        context.draft.readme,
        WORKSHOP_EDITOR_README_MAX_BYTES,
      );
  return boundedAuthoringResponse(
    'README',
    workshopAuthoringReadmeReadModelSchemaV1.parse({
      draftId: context.row.draftId,
      revision: context.row.revision,
      readme: context.draft.readme,
      byteLength,
    }),
  );
}

export function projectAuthoringStyleList(context: LoadedAuthoringDraftContext) {
  return boundedAuthoringResponse(
    'style list',
    workshopAuthoringStyleListSchemaV1.parse({
      draftId: context.row.draftId,
      revision: context.row.revision,
      styles: context.draft.ordering.styleOrder.map((path, order) => {
        const content = context.draft.styles[path];
        if (content === undefined) {
          return authoringReadIntegrityFailure(
            'Workshop style ordering references a missing file',
          );
        }
        return { path, order, byteLength: Buffer.byteLength(content, 'utf8') };
      }),
    }),
  );
}

export function projectAuthoringStyle(
  context: LoadedAuthoringDraftContext,
  rawPath: string,
) {
  const path = draftStylePathSchemaV1.parse(rawPath);
  const content = context.draft.styles[path];
  if (content === undefined) return null;
  const byteLength = requireTextBytes(
    'CSS file',
    content,
    WORKSHOP_EDITOR_STYLE_MAX_BYTES,
  );
  return boundedAuthoringResponse(
    'CSS file',
    workshopAuthoringStyleReadModelSchemaV1.parse({
      draftId: context.row.draftId,
      revision: context.row.revision,
      path,
      content,
      byteLength,
    }),
  );
}

async function loadAssetDescriptors(
  transaction: WorkshopDatabaseTransaction,
  context: LoadedAuthoringDraftContext,
): Promise<readonly WorkshopAuthoringAssetDescriptorV1[]> {
  const { row, draft } = context;
  const assets = Object.entries(draft.assets);
  if (assets.length === 0) return [];

  const privateObjectIds = assets.flatMap(([, asset]) => (
    asset.source.kind === 'draft_private' ? [asset.source.privateObjectId] : []
  ));
  const assetUuids = assets.map(([assetId]) => assetId.slice('asset_'.length));
  const releaseIds = new Set<string>();
  if (row.workItemReleaseId) releaseIds.add(row.workItemReleaseId);
  assets.forEach(([, asset]) => {
    if (asset.source.kind === 'inherited_release') releaseIds.add(asset.source.releaseId);
  });

  const privateRows = privateObjectIds.length === 0 ? [] : await transaction.select({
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
  ).where(inArray(workshopPrivateImageObjects.privateObjectId, privateObjectIds));

  const releaseRows = releaseIds.size === 0 ? [] : await transaction.select({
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
  ));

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
        || published.mimeType !== 'image/webp'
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
        mimeType: 'image/webp' as const,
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
        || inherited.mimeType !== 'image/webp'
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
        mimeType: 'image/webp' as const,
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
    if (
      !privateObject
      || privateObject.packageRecordId !== row.packageRecordId
      || privateObject.state !== 'active'
      || privateObject.blobId !== asset.blobId
      || privateObject.mimeType !== 'image/webp'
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
      mimeType: 'image/webp' as const,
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
}

export async function projectAuthoringAssets(
  transaction: WorkshopDatabaseTransaction,
  context: LoadedAuthoringDraftContext,
) {
  return boundedAuthoringResponse(
    'assets',
    workshopAuthoringAssetsReadModelSchemaV1.parse({
      draftId: context.row.draftId,
      revision: context.row.revision,
      assets: await loadAssetDescriptors(transaction, context),
    }),
  );
}

async function withDraftContext<Result>(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
  project: (context: LoadedAuthoringDraftContext) => Result | Promise<Result>,
) {
  const context = await loadAuthoringDraftContext(transaction, actor, draftId);
  return context ? project(context) : null;
}

export const readAuthoringEditorBasic = (
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
) => withDraftContext(transaction, actor, draftId, projectAuthoringEditorBasic);

export const readAuthoringEditorRelations = (
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
) => withDraftContext(transaction, actor, draftId, projectAuthoringEditorRelations);

export const readAuthoringEntryList = (
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
) => withDraftContext(transaction, actor, draftId, projectAuthoringEntryList);

export async function readAuthoringEntry(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  address: Readonly<{ draftId: string; entryId: string }>,
) {
  return withDraftContext(
    transaction,
    actor,
    address.draftId,
    (context) => projectAuthoringEntry(context, address.entryId),
  );
}

export const readAuthoringReadme = (
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
) => withDraftContext(transaction, actor, draftId, projectAuthoringReadme);

export const readAuthoringStyleList = (
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
) => withDraftContext(transaction, actor, draftId, projectAuthoringStyleList);

export async function readAuthoringStyle(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  address: Readonly<{ draftId: string; path: string }>,
) {
  return withDraftContext(
    transaction,
    actor,
    address.draftId,
    (context) => projectAuthoringStyle(context, address.path),
  );
}

export async function readAuthoringAssets(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
) {
  const context = await loadAuthoringDraftContext(transaction, actor, draftId);
  return context ? projectAuthoringAssets(transaction, context) : null;
}

export function projectAuthoringOpeningPresets(context: LoadedAuthoringDraftContext) {
  const value = { openingPresets: context.draft.openingPresets, openingPresetOrder: context.draft.ordering.openingPresetOrder };
  requireWorkshopAuthoringOpeningPresetsSize(value);
  return boundedAuthoringResponse('opening presets', workshopAuthoringOpeningPresetsReadModelSchemaV1.parse({ draftId: context.row.draftId, revision: context.row.revision, ...value }));
}
export async function loadAuthoringOpeningPresets(actor: WorkshopActor, transaction: WorkshopDatabaseTransaction, draftId: string) {
  return withDraftContext(transaction, actor, draftId, projectAuthoringOpeningPresets);
}

export const readAuthoringOpeningPresets = (transaction: WorkshopDatabaseTransaction, actor: WorkshopActor, draftId: string) => withDraftContext(transaction, actor, draftId, projectAuthoringOpeningPresets);
