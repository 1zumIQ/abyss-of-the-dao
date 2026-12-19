import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import type { z } from 'zod';

import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import { assetIdSchema, assetPathSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import type { ReadonlyAuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import { workshopDraftEntryEdits } from '@daoyuan/domain/entry-patch';
import { isWorkshopEntityEntry, isWorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';

import {
  WorkshopAuthoringCommandSchemaVersion,
  WorkshopAuthoringError,
  savedAuthoringDraftSchemaV1,
  draftMutationBodySchemaV1,
  draftMutationAddressSchemaV1,
  workshopDraftLocatorSchema,
} from './contracts';
import { mapWorkshopEntryPatchImages } from '@daoyuan/domain/entry-content';
import { isAddedEntityEntry } from './entry-operations';

const renameDraftAssetBodyDataSchemaV1 = draftMutationBodySchemaV1.extend({
  path: assetPathSchemaV1,
});

export const renameDraftAssetBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  renameDraftAssetBodyDataSchemaV1,
);

export const renameDraftAssetCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  renameDraftAssetBodyDataSchemaV1.extend({
    ...workshopDraftLocatorSchema.shape,
    assetId: assetIdSchema,
  }),
);

export const deleteDraftAssetBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftMutationBodySchemaV1,
);

export const deleteDraftAssetCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftMutationAddressSchemaV1.extend({ assetId: assetIdSchema }),
);

const deleteDraftCoverBodyDataSchemaV1 = draftMutationBodySchemaV1.extend({
  assetId: assetIdSchema,
});

export const deleteDraftCoverBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  deleteDraftCoverBodyDataSchemaV1,
);

export const deleteDraftCoverCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  deleteDraftCoverBodyDataSchemaV1.extend(workshopDraftLocatorSchema.shape),
);

export const renamedDraftAssetSchemaV1 = savedAuthoringDraftSchemaV1.extend({
  assetId: assetIdSchema,
  path: assetPathSchemaV1,
});

export const deletedDraftAssetSchemaV1 = savedAuthoringDraftSchemaV1.extend({
  assetId: assetIdSchema,
});

export type RenameDraftAssetCommandV1 = z.infer<typeof renameDraftAssetCommandSchemaV1>;
export type DeleteDraftAssetCommandV1 = z.infer<typeof deleteDraftAssetCommandSchemaV1>;
export type DeleteDraftCoverCommandV1 = z.infer<typeof deleteDraftCoverCommandSchemaV1>;
export type RenamedDraftAsset = z.infer<typeof renamedDraftAssetSchemaV1>;
export type DeletedDraftAsset = z.infer<typeof deletedDraftAssetSchemaV1>;

type RewrittenDraftAssetReferences = Readonly<{
  sourcePath: string;
  entryContents: Readonly<Record<string, string>>;
  readme: string | null;
  styles: Readonly<Record<string, string>>;
}>;

function withRewrittenReferences(
  draft: ReadonlyAuthoringDraftData,
  references: RewrittenDraftAssetReferences,
): ReadonlyAuthoringDraftData {
  // Asset paths are rewritten in the bodies the Draft owns; a replacement's
  // images name assets by ID, which a rename keeps.
  const entityEntries = Object.entries(draft.entries)
    .filter(([, entry]) => isAddedEntityEntry(entry));
  if (
    entityEntries.length !== Object.keys(references.entryContents).length
    || entityEntries.some(([entryId]) => !(entryId in references.entryContents))
  ) {
    throw new WorkshopAuthoringError(
      'DRAFT_REVISION_CONFLICT',
      'The prepared asset rewrite is based on a stale Draft',
    );
  }
  const entries = { ...draft.entries };
  for (const [entryId, entry] of entityEntries) {
    if (!isAddedEntityEntry(entry)) continue;
    const content = references.entryContents[entryId];
    if (content === undefined || content === entry.content.worldbook.content) continue;
    entries[entryId] = {
      ...entry,
      content: {
        ...entry.content,
        worldbook: { ...entry.content.worldbook, content },
      },
    };
  }
  return {
    ...draft,
    entries,
    readme: references.readme,
    styles: { ...references.styles },
  };
}

export function renameDraftAsset(
  current: ReadonlyAuthoringDraftData,
  assetId: string,
  path: string,
  references: RewrittenDraftAssetReferences,
): ReadonlyAuthoringDraftData {
  const asset = current.assets[assetId];
  if (!asset) {
    throw new WorkshopAuthoringError('ASSET_NOT_FOUND', 'The Draft asset does not exist');
  }
  if (asset.path !== references.sourcePath) {
    throw new WorkshopAuthoringError(
      'DRAFT_REVISION_CONFLICT',
      'The prepared asset rewrite is based on a stale Draft',
    );
  }
  if (asset.path === WORKSHOP_DYMOD_COVER_ASSET_PATH || path === WORKSHOP_DYMOD_COVER_ASSET_PATH) {
    throw new WorkshopAuthoringError(
      'ASSET_PATH_CONFLICT',
      'The reserved cover path can only be changed from Basic Information',
    );
  }
  if (Object.entries(current.assets).some(
    ([candidateId, candidate]) => candidateId !== assetId && candidate.path === path,
  )) {
    throw new WorkshopAuthoringError(
      'ASSET_PATH_CONFLICT',
      'The Draft asset path is already in use',
    );
  }
  return {
    ...withRewrittenReferences(current, references),
    assets: {
      ...current.assets,
      [assetId]: { ...asset, path },
    },
  };
}

export function deleteDraftAsset(
  current: ReadonlyAuthoringDraftData,
  assetId: string,
  references: RewrittenDraftAssetReferences,
): ReadonlyAuthoringDraftData {
  return deleteDraftAssetWithScope(current, assetId, references, false);
}

export function deleteDraftCover(
  current: ReadonlyAuthoringDraftData,
  assetId: string,
  references: RewrittenDraftAssetReferences,
): ReadonlyAuthoringDraftData {
  return deleteDraftAssetWithScope(current, assetId, references, true);
}

function deleteDraftAssetWithScope(
  current: ReadonlyAuthoringDraftData,
  assetId: string,
  references: RewrittenDraftAssetReferences,
  coverMutation: boolean,
): ReadonlyAuthoringDraftData {
  const asset = current.assets[assetId];
  if (!asset) {
    throw new WorkshopAuthoringError('ASSET_NOT_FOUND', 'The Draft asset does not exist');
  }
  if (asset.path !== references.sourcePath) {
    throw new WorkshopAuthoringError(
      'DRAFT_REVISION_CONFLICT',
      'The prepared asset rewrite is based on a stale Draft',
    );
  }
  if ((asset.path === WORKSHOP_DYMOD_COVER_ASSET_PATH) !== coverMutation) {
    throw new WorkshopAuthoringError(
      'ASSET_PATH_CONFLICT',
      coverMutation
        ? 'The Basic Information cover mutation can only remove the reserved cover path'
        : 'The reserved cover path can only be removed from Basic Information',
    );
  }
  const rewritten = withRewrittenReferences(current, references);
  const assets = { ...rewritten.assets };
  delete assets[assetId];
  const entries = { ...rewritten.entries };
  for (const [entryId, entry] of Object.entries(entries)) {
    if (isWorkshopReplacementEntry(entry)) {
      if (!isWorkshopEntityEntry(entry)) continue;
      const { patch: previous, textPatch, ...rest } = entry;
      if (!previous) continue;
      const patch = mapWorkshopEntryPatchImages(previous, image => image.assetId === assetId ? undefined : image);
      if (!canonicalJsonEquals(patch, previous)) {
        entries[entryId] = { ...rest, ...workshopDraftEntryEdits({ patch, textPatch }) };
      }
      continue;
    }
    if (!isAddedEntityEntry(entry)) continue;
    if (!entry.content.images.some((image) => image.assetId === assetId)) continue;
    entries[entryId] = {
      ...entry,
      content: {
        ...entry.content,
        images: entry.content.images.map((image) => ({
          ...image,
          assetId: image.assetId === assetId ? null : image.assetId,
        })),
      },
    };
  }
  return {
    ...rewritten,
    entries,
    assets,
  };
}
