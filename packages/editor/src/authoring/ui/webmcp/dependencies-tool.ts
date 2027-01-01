'use client';
import type { WebMcpTool } from '@daoyuan/webmcp/registration';
import * as z from 'zod';

import { workshopDraftResolutionPreviewSchemaV1 } from '@daoyuan/editor/authoring/domain';
import { savedAuthoringDraftSchemaV1 } from '@daoyuan/editor/domain/contracts';
import { publicReleaseRelationItemSchemaV1 } from '@daoyuan/registry/domain/contracts';
import { isActiveRelationTargetId } from '@daoyuan/domain/resolution/historical-relations';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { draftPendingSaveSectionIds } from '../state/navigation-guard';
import {
  abortableRead, createDraftTool, editorPath, expectedDraftRevisionSchema,
  requireCurrentDraftRevision, savedChange, structural, throwIfAborted,
  type DraftToolAccess, type DraftToolRuntime,
} from './draft-tool-runtime';

const previewSchema = z.strictObject({ action: z.literal('preview') });
const targetIdSchema = publicReleaseRelationItemSchemaV1.shape.targetId.describe("ID of the dependency to remove: daoyuan.core, a published MOD/DLC, or a card component an older draft still names.");
/**
 * Old component relations may be removed. Dynamic draws are optional unless explicitly required.
 */
const activeTargetIdSchema = publicReleaseRelationItemSchemaV1.shape.targetId
  .refine(isActiveRelationTargetId, "Card components are no longer relation targets. Depend on daoyuan.core or a published package. Preview plans character pools automatically.")
  .describe("ID of daoyuan.core or a published MOD/DLC to depend on. Find it with list_targets.");
const managementSchema = z.discriminatedUnion('action', [
  previewSchema,
  z.strictObject({
    action: z.literal('set'), expectedRevision: expectedDraftRevisionSchema,
    targetId: activeTargetIdSchema, range: publicReleaseRelationItemSchemaV1.shape.range.describe("SemVer dependency range, such as ^5.3.0. Existing dependencies are updated to this range."),
  }),
  z.strictObject({ action: z.literal('remove'), expectedRevision: expectedDraftRevisionSchema, targetId: targetIdSchema }),
]);

const previewResultSchema = z.object({
  ...workshopDraftResolutionPreviewSchemaV1.shape,
  unsavedSectionIds: z.array(z.string()).readonly(),
  review: z.object({ requirements: z.string(), previousFeedback: z.string().nullable() }),
});
const managementResultSchema = z.union([
  previewResultSchema,
  savedChange(['set', 'remove'], { ...savedAuthoringDraftSchemaV1.shape, targetId: targetIdSchema }),
]);

export function createDependenciesTool(runtime: DraftToolRuntime, { canEdit }: DraftToolAccess): WebMcpTool {
  return createDraftTool({
    name: 'daoyuan.workshop.manage_dependencies',
    title: "Manage MOD dependencies",
    description: canEdit
      ? "Add, update, or remove current MOD dependencies, or preview saved dependency and conflict compatibility. Read current relations with inspect_draft (view=relations). Saves unsaved edits before mutations and preserves other dependencies and all conflicts. Preview checks saved content only and changes nothing: findings name each failed constraint, its dependency path and the DaoYuan versions it blocks, and replacements.owners give the exact versions for inspect_draft (view=replacement_targets). A resolvable draft is not an approved one."
      : "Preview saved dependency and conflict compatibility, returning compatible DaoYuan versions, failed constraints and exact replacement owner versions. This draft is read-only, so only preview is available.",
    inputSchema: canEdit ? managementSchema : previewSchema,
    // Previewing changes nothing, but a call may set or remove a dependency.
    effect: canEdit ? 'modifies' : 'none',
    dataSchema: canEdit ? managementResultSchema : previewResultSchema,
    failureMessage: "The MOD dependency action could not be completed.",
    run: (input, signal) => Effect.gen(function* () {
      throwIfAborted(signal);
      if (input.action === 'preview') {
        const preview = yield* abortableRead(runtime.api.getDraftResolutionPreview(runtime.draftId), signal);
        requireCurrentDraftRevision(runtime, preview.revision);
        return {
          ...preview,
          unsavedSectionIds: draftPendingSaveSectionIds(runtime.coordinator.getSnapshot()),
          // Resolution, publishing requirements and a reviewer's decision are separate sources.
          review: {
            requirements: 'daoyuan.workshop.read_authoring_guide, section "Resolve dependency failures"',
            previousFeedback: runtime.getEditor().rejection === null
              ? null
              : 'daoyuan.workshop.inspect_draft, view=submission',
          },
        };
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
      })), ['relations'], signal));
    }),
  });
}
