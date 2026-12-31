'use client';
import type { WebMcpTool } from '@daoyuan/webmcp/registration';
import * as z from 'zod';

import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import { assetIdSchema, assetPathSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { assetReferenceSectionIds } from '../editor/asset-reference-sections';
import {
  createDraftTool,
  editorPath,
  expectedDraftRevisionSchema,
  savedChange,
  structural,
  throwIfAborted,
  WorkshopWebMcpError,
  type DraftToolAccess,
  type DraftToolRuntime,
} from './draft-tool-runtime';
import { readAssets } from './inspect-current-tools';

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
