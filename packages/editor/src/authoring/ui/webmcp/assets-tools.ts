'use client';
import { createWebMcpTool, type WebMcpTool } from '@daoyuan/webmcp/registration';
import { z } from 'zod';

import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import { assetIdSchema, assetPathSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  editorPath,
  expectedDraftRevisionSchema,
  executeSignal,
  mutationToolAnnotations,
  safely,
  structural,
  throwIfAborted,
  WorkshopWebMcpError,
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

function assetReferenceReloads(runtime: DraftToolRuntime): string[] {
  return Object.keys(runtime.coordinator.getSnapshot().sections).filter((sectionId) => (
    sectionId === 'assets'
    || sectionId === 'readme'
    || sectionId === 'style-list'
    || sectionId.startsWith('entry:')
    || sectionId.startsWith('style:')
  ));
}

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
        assetReferenceReloads(runtime),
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
        assetReferenceReloads(runtime),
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
        assetReferenceReloads(runtime),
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

export function createAssetsTools(runtime: DraftToolRuntime): WebMcpTool[] {
  if (!runtime.mutationToolsEnabled || !runtime.editor.permissions.canEdit) return [];
  return [
    createWebMcpTool({
      name: 'daoyuan.workshop.manage_assets',
      title: "Manage existing draft images",
      description: "Rename or delete existing draft images and update or remove their references. Covers support deletion only. Saves the user's unsaved edits before execution.",
      inputSchema: manageAssetsInputSchema,
      annotations: mutationToolAnnotations(),
      execute: (input, invocation) => safely(
        "The draft image action could not be completed.",
        manageAssets(runtime, input, executeSignal(invocation)),
      ),
    }),
  ];
}
