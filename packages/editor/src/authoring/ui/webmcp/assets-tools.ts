'use client';
import type { WebMcpTool } from '@daoyuan/webmcp/registration';
import * as z from 'zod';

import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import { assetIdSchema, assetPathSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { validationLocatorSchemaV1 } from '@daoyuan/rules/findings';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { identicalAssetGroups, workshopAuthoringAssetDescriptorSchemaV1 } from '@daoyuan/editor/authoring/domain';

import { assetReferenceSectionIds } from '../editor/asset-reference-sections';
import { draftPendingSaveSectionIds } from '../state/navigation-guard';
import {
  abortableRead,
  createDraftTool,
  draftRevisionSchema,
  editorPath,
  expectedDraftRevisionSchema,
  requireCurrentDraftRevision,
  savedChange,
  structural,
  throwIfAborted,
  WorkshopWebMcpError,
  type DraftToolAccess,
  type DraftToolRuntime,
} from './draft-tool-runtime';
import { readAssets } from './inspect-current-tools';

const IMAGE_USES_MAX = 100;

const imageUsesInputSchema = z.strictObject({
  assetIds: z.array(assetIdSchema).min(1).max(IMAGE_USES_MAX).optional().describe(
    "Images to look up, available from inspect_draft (view=assets). Without it: the images that hold the same file as another one, and the images nothing uses.",
  ),
});

const imageUsesSchema = z.object({
  revision: draftRevisionSchema,
  unsavedSectionIds: z.array(z.string()).readonly().describe("Sections with unsaved edits. Uses in those edits are missing here."),
  complete: z.boolean().describe("False when a reference in the draft does not resolve. An image without uses may then be used after all; run validate_draft."),
  total: z.number().int().describe(`Images that matched. The first ${IMAGE_USES_MAX} are in images.`),
  images: z.array(z.object({
    ...workshopAuthoringAssetDescriptorSchemaV1.pick({ assetId: true, label: true, path: true }).shape,
    isCover: z.boolean(),
    identicalAssetIds: z.array(assetIdSchema).describe("Other images of this draft that hold exactly the same file."),
    uses: z.array(validationLocatorSchemaV1).describe(
      "Where the image is used. An entry pointer such as /content/images/0/assetId is a path for manage_entries (action=edit); /patch/2/value is an operation of a replacement's patch, which adds the image to the original's. A text refers to the image by its path.",
    ),
  })),
  missingAssetIds: z.array(assetIdSchema).describe("Requested images that the draft does not have."),
});

/** Finds duplicate and unused images and where each image is used, so that an author can choose which one to keep. */
export function createImageUsesTool(runtime: DraftToolRuntime): WebMcpTool {
  return createDraftTool({
    name: 'daoyuan.workshop.read_image_uses',
    title: "Find duplicate images and where images are used",
    description: "Read which saved draft images hold the same file, and every entry, README and CSS file that uses each one. A release cannot use two images with the same file: point the uses at the image to keep, then delete the unused one with manage_assets.",
    inputSchema: imageUsesInputSchema,
    effect: 'none',
    dataSchema: imageUsesSchema,
    failureMessage: "The uses of the draft images could not be read.",
    run: ({ assetIds }, signal) => Effect.gen(function* () {
      const [{ assets }, { revision, complete, references }] = yield* Effect.all([
        readAssets(runtime, signal),
        abortableRead(runtime.api.getAssetReferences(runtime.draftId), signal),
      ], { concurrency: 2 });
      const identical = new Map(identicalAssetGroups(assets).flatMap((group) => {
        const groupIds = group.map(({ assetId }) => assetId);
        return groupIds.map((assetId) => [assetId, groupIds.filter((other) => other !== assetId)]);
      }));
      const requested = assetIds && new Set(assetIds);
      const matched = assets.filter(({ assetId }) => (
        requested ? requested.has(assetId) : identical.has(assetId) || !Object.hasOwn(references, assetId)
      ));
      return {
        revision: requireCurrentDraftRevision(runtime, revision),
        unsavedSectionIds: draftPendingSaveSectionIds(runtime.coordinator.getSnapshot()),
        complete,
        total: matched.length,
        images: matched.slice(0, IMAGE_USES_MAX).map(({ assetId, label, path }) => ({
          assetId,
          label,
          path,
          isCover: path === WORKSHOP_DYMOD_COVER_ASSET_PATH,
          identicalAssetIds: identical.get(assetId) ?? [],
          uses: references[assetId] ?? [],
        })),
        missingAssetIds: (assetIds ?? []).filter((assetId) => !matched.some((asset) => asset.assetId === assetId)),
      };
    }),
  });
}

const manageAssetsInputSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('rename'),
    expectedRevision: expectedDraftRevisionSchema,
    assetId: assetIdSchema.describe("ID of the image to rename, available from inspect_draft (view=assets)."),
    path: assetPathSchemaV1.describe("New image path, such as assets/portrait.webp."),
  }),
  z.strictObject({
    action: z.literal('delete'),
    expectedRevision: expectedDraftRevisionSchema,
    assetId: assetIdSchema.describe("ID of a regular image to delete, available from inspect_draft (view=assets)."),
  }),
  z.strictObject({
    action: z.literal('delete_cover').describe("Remove the current cover and its references."),
    expectedRevision: expectedDraftRevisionSchema,
    assetId: assetIdSchema.describe("Current cover image ID, available from inspect_draft (view=assets)."),
  }),
]);

const managedAssetSchema = z.discriminatedUnion('action', [
  savedChange(['rename'], { assetId: assetIdSchema, path: assetPathSchemaV1 }),
  savedChange(['delete', 'delete_cover'], { assetId: assetIdSchema }),
]);

const manageAssets = Effect.fn('editor.webmcp.manage-assets')(function* (
  runtime: DraftToolRuntime,
  input: z.infer<typeof manageAssetsInputSchema>,
  signal: AbortSignal,
) {
  const assets = yield* readAssets(runtime, signal);
  const target = assets.assets.find(({ assetId }) => assetId === input.assetId);
  if (!target) {
    throw new WorkshopWebMcpError(
      'ASSET_NOT_FOUND',
      "This image is not in the current draft. Reload the image list.",
    );
  }
  throwIfAborted(signal);
  if (input.action !== 'delete_cover' && target.path === WORKSHOP_DYMOD_COVER_ASSET_PATH) {
    throw new WorkshopWebMcpError(
      'USE_DELETE_COVER_ACTION',
      "Use delete_cover to remove a cover. Covers cannot be renamed.",
    );
  }
  if (input.action === 'delete_cover' && target.path !== WORKSHOP_DYMOD_COVER_ASSET_PATH) {
    throw new WorkshopWebMcpError(
      'ASSET_IS_NOT_COVER',
      "The selected image is not the current cover. Use delete for regular images.",
    );
  }
  switch (input.action) {
    case 'rename': {
      const result = yield* awaitPort(structural(
        runtime,
        'rename_draft_asset',
        input.expectedRevision,
        (expectedRevision) => runtime.api.renameAsset({
          draftId: runtime.draftId,
          assetId: input.assetId,
          expectedRevision,
          path: input.path,
        }),
        assetReferenceSectionIds(runtime.coordinator.getSnapshot()),
        signal,
      ));
      return {
        action: input.action,
        assetId: result.assetId,
        path: result.path,
        revision: result.revision,
        changed: result.changed,
        editorPath: editorPath(runtime.draftId, 'assets'),
      };
    }
    case 'delete': {
      const result = yield* awaitPort(structural(
        runtime,
        'delete_draft_asset',
        input.expectedRevision,
        (expectedRevision) => runtime.api.deleteAsset({
          draftId: runtime.draftId,
          assetId: input.assetId,
          expectedRevision,
        }),
        assetReferenceSectionIds(runtime.coordinator.getSnapshot()),
        signal,
      ));
      return {
        action: input.action,
        assetId: result.assetId,
        revision: result.revision,
        changed: result.changed,
        editorPath: editorPath(runtime.draftId, 'assets'),
      };
    }
    case 'delete_cover': {
      const result = yield* awaitPort(structural(
        runtime,
        'delete_draft_cover',
        input.expectedRevision,
        (expectedRevision) => runtime.api.deleteCover({
          draftId: runtime.draftId,
          assetId: input.assetId,
          expectedRevision,
        }),
        assetReferenceSectionIds(runtime.coordinator.getSnapshot()),
        signal,
      ));
      return {
        action: input.action,
        assetId: result.assetId,
        revision: result.revision,
        changed: result.changed,
        editorPath: editorPath(runtime.draftId, 'basic'),
      };
    }
  }
});

export function createAssetsTool(runtime: DraftToolRuntime, { canEdit }: DraftToolAccess): WebMcpTool | null {
  if (!canEdit) return null;
  return createDraftTool({
    name: 'daoyuan.workshop.manage_assets',
    title: "Manage existing draft images",
    description: "Rename or delete existing draft images and update or remove their references. Covers support deletion only. Saves the user's unsaved edits before execution.",
    inputSchema: manageAssetsInputSchema,
    effect: 'consequential',
    dataSchema: managedAssetSchema,
    failureMessage: "The draft image action could not be completed.",
    run: (input, signal) => manageAssets(runtime, input, signal),
  });
}
