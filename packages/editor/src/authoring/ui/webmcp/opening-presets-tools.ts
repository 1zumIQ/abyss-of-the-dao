'use client';
import { workshopEntryId } from '@daoyuan/content/workshop-identity';
import { openingPresetContentSchema } from '@daoyuan/domain/opening/contracts';
import type { WebMcpTool } from '@daoyuan/webmcp/registration';
import { v7 as uuidV7 } from 'uuid';
import * as z from 'zod';

import { entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { isExactWorkshopOrder } from '@daoyuan/domain/entry-content';

import { openingPresetsSectionValue, openingPresetsValueSchema, type OpeningPresetsValue } from '../api/opening-presets';
import {
  abortableRead, createDraftTool, editorPath, expectedDraftRevisionSchema,
  requireCurrentDraftRevision, savedChange, structural, throwIfAborted,
  WorkshopWebMcpError, type DraftToolAccess, type DraftToolRuntime,
} from './draft-tool-runtime';

const presetIdSchema = entryIdSchema.describe("Preset ID, available from inspect_draft (view=opening_presets).");
const valueSchema = openingPresetContentSchema.describe("Complete preset content, including name, complete/partial scope, and character, technique, fortune, companion, and opening fields. Updating replaces only the specified preset.");
const inputSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('create'), expectedRevision: expectedDraftRevisionSchema, value: valueSchema }),
  z.strictObject({ action: z.literal('update'), expectedRevision: expectedDraftRevisionSchema, entryId: presetIdSchema, value: valueSchema }),
  z.strictObject({ action: z.literal('delete'), expectedRevision: expectedDraftRevisionSchema, entryId: presetIdSchema }),
  z.strictObject({
    action: z.literal('reorder'), expectedRevision: expectedDraftRevisionSchema,
    openingPresetOrder: z.array(entryIdSchema)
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
    ...openingPresetsValueSchema.parse(local.value),
  };
  const loaded = yield* abortableRead(runtime.api.getOpeningPresets(runtime.draftId), signal);
  return {
    source: 'server' as const,
    revision: requireCurrentDraftRevision(runtime, loaded.revision),
    ...openingPresetsSectionValue(loaded),
  };
});

export function requireOpeningPreset(presets: OpeningPresetsValue['openingPresets'], entryId: string) {
  if (!Object.hasOwn(presets, entryId)) throw new WorkshopWebMcpError(
    'OPENING_PRESET_NOT_FOUND', "This opening preset is not in the current draft. Reload the preset list.",
  );
  return presets[entryId]!;
}

const managedPresetSchema = savedChange(['create', 'update', 'delete', 'reorder'], {
  entryId: entryIdSchema.optional().describe("The preset the action concerned. A reorder concerns them all."),
});

export function createOpeningPresetsTool(runtime: DraftToolRuntime, { canEdit }: DraftToolAccess): WebMcpTool | null {
  if (!canEdit) return null;
  return createDraftTool({
    name: 'daoyuan.workshop.manage_opening_presets',
    title: "Manage opening presets",
    description: "Create, update, reorder, or delete complete-opening and partial-combination presets. Creation may include full content; updates replace only the selected preset, and deletion removes it. Read presets with inspect_draft first. Saves unsaved edits before execution.",
    inputSchema,
    effect: 'consequential',
    dataSchema: managedPresetSchema,
    failureMessage: "The opening preset action could not be completed.",
    run: (input, signal) => Effect.gen(function* () {
      throwIfAborted(signal);
      return yield* awaitPort(structural(runtime, 'save_opening_presets', input.expectedRevision, (revision) => runPromise(Effect.gen(function* () {
        // Read after the coordinator has flushed human edits, then CAS the
        // existing collection. Other presets and their order remain intact.
        const loaded = yield* abortableRead(runtime.api.getOpeningPresets(runtime.draftId), signal);
        requireCurrentDraftRevision(runtime, loaded.revision);
        // The parse copies the collection, which is edited in place below.
        const value = openingPresetsValueSchema.parse(loaded);
        let entryId: string | undefined;
        if (input.action === 'create') {
          entryId = workshopEntryId(uuidV7());
          value.openingPresets[entryId] = input.value;
          value.openingPresetOrder.push(entryId);
        } else if (input.action === 'reorder') {
          const order = input.openingPresetOrder;
          if (!isExactWorkshopOrder(order, value.openingPresetOrder)) throw new WorkshopWebMcpError(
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
      })), ['opening-presets'], signal, input.action === 'create' ? undefined : (sectionId) => sectionId === 'opening-presets'));
    }),
  });
}
