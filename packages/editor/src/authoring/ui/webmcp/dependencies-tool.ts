'use client';
import { createWebMcpTool } from '@daoyuan/webmcp/registration';
import { z } from 'zod';

import { publicReleaseRelationItemSchemaV1 } from '@daoyuan/registry/domain/contracts';
import { isActiveRelationTargetId } from '@daoyuan/domain/resolution/historical-relations';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  abortableRead, editorPath, expectedDraftRevisionSchema, executeSignal,
  mutationToolAnnotations, readToolAnnotations, requireCurrentDraftRevision,
  safely, structural, throwIfAborted, type DraftToolRuntime,
} from './draft-tool-runtime';

const previewSchema = z.strictObject({ action: z.literal('preview') });
const targetIdSchema = publicReleaseRelationItemSchemaV1.shape.targetId.describe("ID of the dependency to remove: daoyuan.core, a published MOD/DLC, or a card component an older draft still names.");
/**
 * New relations name only `daoyuan.core` and packages. A card component an
 * older Draft still names can only be removed; depend on `daoyuan.core`, or on
 * the official character-pool DLC for the Workshop character injection, instead.
 */
const activeTargetIdSchema = publicReleaseRelationItemSchemaV1.shape.targetId
  .refine(isActiveRelationTargetId, "Card components are no longer relation targets. Depend on daoyuan.core, or on dlc:daoyuan.workshop_character_pool for the Workshop character pool.")
  .describe("ID of daoyuan.core or a published MOD/DLC to depend on. Find it with search_registry_targets.");
const managementSchema = z.discriminatedUnion('action', [
  previewSchema,
  z.strictObject({
    action: z.literal('set'), expectedRevision: expectedDraftRevisionSchema,
    targetId: activeTargetIdSchema, range: publicReleaseRelationItemSchemaV1.shape.range.describe("SemVer dependency range, such as ^5.3.0. Existing dependencies are updated to this range."),
  }),
  z.strictObject({ action: z.literal('remove'), expectedRevision: expectedDraftRevisionSchema, targetId: targetIdSchema }),
]);

export function createDependenciesTool(runtime: DraftToolRuntime) {
  const editable = runtime.mutationToolsEnabled && runtime.editor.permissions.canEdit;
  return createWebMcpTool({
    name: 'daoyuan.workshop.manage_dependencies',
    title: "Manage MOD dependencies",
    description: editable
      ? "Add, update, or remove current MOD dependencies, or preview saved dependency and conflict compatibility. Read current relations with inspect_draft (view=relations). Saves unsaved edits before mutations and preserves other dependencies and all conflicts. Preview checks saved content only."
      : "Preview saved dependency and conflict compatibility, returning compatible DaoYuan versions and issues. This draft is read-only, so only preview is available.",
    inputSchema: editable ? managementSchema : previewSchema,
    annotations: editable ? mutationToolAnnotations() : readToolAnnotations(),
    execute: (input, invocation) => safely("The MOD dependency action could not be completed.", Effect.gen(function* () {
      const signal = executeSignal(invocation);
      throwIfAborted(signal);
      if (input.action === 'preview') {
        const preview = yield* abortableRead(runtime.api.getDraftResolutionPreview(runtime.draftId), signal);
        requireCurrentDraftRevision(runtime, preview.revision);
        return preview;
      }
      return yield* awaitPort(structural(runtime, 'save_draft_relations', input.expectedRevision, (revision) => runPromise(Effect.gen(function* () {
        const loaded = yield* abortableRead(runtime.api.getRelationsSection(runtime.draftId), signal);
        requireCurrentDraftRevision(runtime, loaded.revision);
        const dependencies = { ...loaded.dependencies };
        if (input.action === 'set') dependencies[input.targetId] = input.range;
        else delete dependencies[input.targetId];
        throwIfAborted(signal);
        const result = yield* awaitPort(runtime.api.saveRelationsSection(runtime.draftId, revision, {
          dependencies, conflicts: loaded.conflicts,
        }));
        return { ...result, action: input.action, targetId: input.targetId, editorPath: editorPath(runtime.draftId, 'relations') };
      })), ['relations']));
    })),
  });
}
