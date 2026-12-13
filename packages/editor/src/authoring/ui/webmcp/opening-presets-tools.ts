'use client';
import { openingPresetContentSchema, OPENING_PRESETS_PER_PACKAGE } from '@daoyuan/domain/opening/contracts';
import { createWebMcpTool, type WebMcpTool } from '@daoyuan/webmcp/registration';
import { v7 as uuidV7 } from 'uuid';
import { z } from 'zod';

import { workshopAuthoringOpeningPresetsReadModelSchemaV1 } from '@daoyuan/editor/authoring/domain';
import { entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  abortableRead, editorPath, expectedDraftRevisionSchema, executeSignal,
  mutationToolAnnotations, requireCurrentDraftRevision, safely, structural,
  throwIfAborted, WorkshopWebMcpError, type DraftToolRuntime,
} from './draft-tool-runtime';

const collectionSchema = workshopAuthoringOpeningPresetsReadModelSchemaV1.pick({
  openingPresets: true, openingPresetOrder: true,
});
const presetIdSchema = entryIdSchema.describe("Preset ID, available from inspect_draft (view=opening_presets).");
const valueSchema = openingPresetContentSchema.describe("Complete preset content, including name, complete/partial scope, and character, technique, fortune, companion, and opening fields. Updating replaces only the specified preset.");
const inputSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('create'), expectedRevision: expectedDraftRevisionSchema, value: valueSchema }),
  z.strictObject({ action: z.literal('update'), expectedRevision: expectedDraftRevisionSchema, entryId: presetIdSchema, value: valueSchema }),
  z.strictObject({ action: z.literal('delete'), expectedRevision: expectedDraftRevisionSchema, entryId: presetIdSchema }),
  z.strictObject({
    action: z.literal('reorder'), expectedRevision: expectedDraftRevisionSchema,
    openingPresetOrder: z.array(entryIdSchema).max(OPENING_PRESETS_PER_PACKAGE)
      .describe("All existing preset IDs in the desired order, each exactly once."),
  }),
]);

export const readOpeningPresets = Effect.fn('editor.webmcp.read-opening-presets')(function* (runtime: DraftToolRuntime, signal: AbortSignal) {
  throwIfAborted(signal);
  const local = runtime.getStructuralAnchor() === 'opening-presets'
    ? runtime.coordinator.getSectionSnapshot('opening-presets') : undefined;
  if (local) return {
    source: 'mounted' as const,
    revision: runtime.coordinator.getSnapshot().revision,
    ...collectionSchema.parse(local.value),
  };
  const loaded = yield* abortableRead(runtime.api.getOpeningPresets(runtime.draftId), signal);
  return {
    source: 'server' as const,
    revision: requireCurrentDraftRevision(runtime, loaded.revision),
    ...collectionSchema.parse(loaded),
  };
});

export function requireOpeningPreset(presets: z.infer<typeof collectionSchema>['openingPresets'], entryId: string) {
  if (!Object.hasOwn(presets, entryId)) throw new WorkshopWebMcpError(
    'OPENING_PRESET_NOT_FOUND', "This opening preset is not in the current draft. Reload the preset list.",
  );
  return presets[entryId]!;
}

export function createOpeningPresetsTool(runtime: DraftToolRuntime): WebMcpTool | null {
  if (!runtime.mutationToolsEnabled || !runtime.editor.permissions.canEdit) return null;
  return createWebMcpTool({
    name: 'daoyuan.workshop.manage_opening_presets',
    title: "Manage opening presets",
    description: "Create, update, reorder, or delete complete-opening and partial-combination presets. Creation may include full content; updates replace only the selected preset, and deletion removes it. Read presets with inspect_draft first. Saves unsaved edits before execution.",
    inputSchema,
    annotations: mutationToolAnnotations(),
    execute: (input, invocation) => safely("The opening preset action could not be completed.", Effect.gen(function* () {
      const signal = executeSignal(invocation);
      throwIfAborted(signal);
      return yield* awaitPort(structural(runtime, 'save_opening_presets', input.expectedRevision, (revision) => runPromise(Effect.gen(function* () {
        // Read after the coordinator has flushed human edits, then CAS the
        // existing collection. Other presets and their order remain intact.
        const loaded = yield* abortableRead(runtime.api.getOpeningPresets(runtime.draftId), signal);
        requireCurrentDraftRevision(runtime, loaded.revision);
        const value = collectionSchema.parse(loaded);
        let entryId: string | undefined;
        if (input.action === 'create') {
          if (value.openingPresetOrder.length >= OPENING_PRESETS_PER_PACKAGE) throw new WorkshopWebMcpError(
            'OPENING_PRESET_LIMIT', "The opening preset limit for this work has been reached.",
          );
          entryId = `entry_${uuidV7()}`;
          value.openingPresets[entryId] = input.value;
          value.openingPresetOrder.push(entryId);
        } else if (input.action === 'reorder') {
          const order = input.openingPresetOrder;
          if (order.length !== value.openingPresetOrder.length || new Set(order).size !== order.length
            || order.some(id => !Object.hasOwn(value.openingPresets, id))) throw new WorkshopWebMcpError(
            'INVALID_PRESET_ORDER', "List all existing preset IDs exactly once, without duplicates or omissions.",
          );
          value.openingPresetOrder = order;
        } else {
          requireOpeningPreset(value.openingPresets, input.entryId);
          entryId = input.entryId;
          if (input.action === 'update') value.openingPresets[entryId] = input.value;
          else {
            delete value.openingPresets[entryId];
            value.openingPresetOrder = value.openingPresetOrder.filter(id => id !== entryId);
          }
        }
        throwIfAborted(signal);
        const result = yield* awaitPort(runtime.api.saveOpeningPresets(runtime.draftId, revision, value));
        const path = editorPath(runtime.draftId, 'opening-presets');
        return {
          revision: result.revision, changed: result.changed, action: input.action, ...(entryId ? { entryId } : {}),
          editorPath: entryId && input.action !== 'delete'
            ? `${path}?${new URLSearchParams({ preset: entryId })}` : path,
        };
      })), ['opening-presets']));
    })),
  });
}
