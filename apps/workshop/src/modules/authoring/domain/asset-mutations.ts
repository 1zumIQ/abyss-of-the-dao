import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  assetIdSchema,
  assetPathSchemaV1,
  authoringDraftDataSchemaV1,
  type AuthoringDraftDataV1,
} from '@/modules/content/domain';

import {
  WorkshopAuthoringCommandSchemaVersion,
  WorkshopAuthoringError,
  savedAuthoringDraftSchemaV1,
  workshopDraftIdSchema,
} from './contracts';

const draftAssetMutationAddressSchemaV1 = z.strictObject({
  draftId: workshopDraftIdSchema,
  assetId: assetIdSchema,
  expectedRevision: z.number().int().nonnegative().safe(),
});

export const renameDraftAssetCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftAssetMutationAddressSchemaV1.extend({ path: assetPathSchemaV1 }),
).strict();

export const deleteDraftAssetCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftAssetMutationAddressSchemaV1,
).strict();

export const renamedDraftAssetSchemaV1 = savedAuthoringDraftSchemaV1.extend({
  assetId: assetIdSchema,
  path: assetPathSchemaV1,
}).strict();

export const deletedDraftAssetSchemaV1 = savedAuthoringDraftSchemaV1.extend({
  assetId: assetIdSchema,
}).strict();

export type RenameDraftAssetCommandV1 = z.infer<typeof renameDraftAssetCommandSchemaV1>;
export type DeleteDraftAssetCommandV1 = z.infer<typeof deleteDraftAssetCommandSchemaV1>;
export type RenamedDraftAsset = z.infer<typeof renamedDraftAssetSchemaV1>;
export type DeletedDraftAsset = z.infer<typeof deletedDraftAssetSchemaV1>;

export type RewrittenDraftAssetReferences = Readonly<{
  sourcePath: string;
  readme: string | null;
  styles: Readonly<Record<string, string>>;
}>;

function withRewrittenReferences(
  draft: AuthoringDraftDataV1,
  references: RewrittenDraftAssetReferences,
): AuthoringDraftDataV1 {
  return {
    ...draft,
    readme: references.readme,
    styles: { ...references.styles },
  };
}

export function renameDraftAsset(
  current: AuthoringDraftDataV1,
  assetId: string,
  path: string,
  references: RewrittenDraftAssetReferences,
): AuthoringDraftDataV1 {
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
  if (Object.entries(current.assets).some(
    ([candidateId, candidate]) => candidateId !== assetId && candidate.path === path,
  )) {
    throw new WorkshopAuthoringError(
      'ASSET_PATH_CONFLICT',
      'The Draft asset path is already in use',
    );
  }
  return authoringDraftDataSchemaV1.parse({
    ...withRewrittenReferences(current, references),
    assets: {
      ...current.assets,
      [assetId]: { ...asset, path },
    },
  });
}

export function deleteDraftAsset(
  current: AuthoringDraftDataV1,
  assetId: string,
  references: RewrittenDraftAssetReferences,
): AuthoringDraftDataV1 {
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
  const assets = { ...current.assets };
  delete assets[assetId];
  const entries = { ...current.entries };
  for (const [entryId, entry] of Object.entries(entries)) {
    if (entry.type !== 'character') continue;
    entries[entryId] = {
      ...entry,
      content: {
        ...entry.content,
        portrait: entry.content.portrait === assetId ? null : entry.content.portrait,
        portraitVariants: entry.content.portraitVariants.map((variant) => ({
          ...variant,
          image: variant.image === assetId ? null : variant.image,
        })),
      },
    };
  }
  return authoringDraftDataSchemaV1.parse({
    ...withRewrittenReferences(current, references),
    entries,
    assets,
  });
}
