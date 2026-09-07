'use client';

import { openingPresetContentSchema, OPENING_PRESETS_PER_PACKAGE } from '@daoyuan/catalog/opening/contracts';
import { createWebMcpTool, type WebMcpTool } from '@daoyuan/webmcp/registration';
import { v7 as uuidV7 } from 'uuid';
import { z } from 'zod';

import { workshopAuthoringOpeningPresetsReadModelSchemaV1 } from '@/modules/authoring/domain/editor-read-model';
import { entryIdSchema } from '@/modules/content/domain/primitives';

import {
  abortableRead, editorPath, expectedDraftRevisionSchema, executeSignal,
  mutationToolAnnotations, requireCurrentDraftRevision, safely, structural,
  throwIfAborted, WorkshopWebMcpError, type DraftToolRuntime,
} from './draft-tool-runtime';

const collectionSchema = workshopAuthoringOpeningPresetsReadModelSchemaV1.pick({
  openingPresets: true, openingPresetOrder: true,
});
const presetIdSchema = entryIdSchema.describe('预设 ID，可从 inspect_draft（view=opening_presets）获取。');
const valueSchema = openingPresetContentSchema.describe('完整的预设内容，包含名称、complete/partial 范围和对应人物、功法、气运、道侣及开场字段。更新时仅替换指定预设。');
const inputSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('create'), expectedRevision: expectedDraftRevisionSchema, value: valueSchema }),
  z.strictObject({ action: z.literal('update'), expectedRevision: expectedDraftRevisionSchema, entryId: presetIdSchema, value: valueSchema }),
  z.strictObject({ action: z.literal('delete'), expectedRevision: expectedDraftRevisionSchema, entryId: presetIdSchema }),
  z.strictObject({
    action: z.literal('reorder'), expectedRevision: expectedDraftRevisionSchema,
    openingPresetOrder: z.array(entryIdSchema).max(OPENING_PRESETS_PER_PACKAGE)
      .describe('按目标顺序列出全部现有预设 ID，每个恰好一次。'),
  }),
]);

export async function readOpeningPresets(runtime: DraftToolRuntime, signal: AbortSignal) {
  throwIfAborted(signal);
  const local = runtime.getStructuralAnchor() === 'opening-presets'
    ? runtime.coordinator.getSectionSnapshot('opening-presets') : undefined;
  if (local) return {
    source: 'mounted' as const,
    revision: runtime.coordinator.getSnapshot().revision,
    ...collectionSchema.parse(local.value),
  };
  const loaded = await abortableRead(runtime.api.getOpeningPresets(runtime.draftId), signal);
  return {
    source: 'server' as const,
    revision: requireCurrentDraftRevision(runtime, loaded.revision),
    ...collectionSchema.parse(loaded),
  };
}

export function requireOpeningPreset(presets: z.infer<typeof collectionSchema>['openingPresets'], entryId: string) {
  if (!Object.hasOwn(presets, entryId)) throw new WorkshopWebMcpError(
    'OPENING_PRESET_NOT_FOUND', '当前草稿中没有这份开局预设，请重新读取预设列表。',
  );
  return presets[entryId]!;
}

export function createOpeningPresetsTool(runtime: DraftToolRuntime): WebMcpTool | null {
  if (!runtime.mutationToolsEnabled || !runtime.editor.permissions.canEdit) return null;
  return createWebMcpTool({
    name: 'daoyuan.workshop.manage_opening_presets',
    title: '管理开局预设',
    description: '创建、更新、排序或删除完整开局与局部组合预设。创建时可一次填写完整内容；更新仅替换指定预设，删除会移除该预设。先用 inspect_draft 读取预设列表或指定预设。执行前会先保存用户尚未保存的编辑。',
    inputSchema,
    annotations: mutationToolAnnotations(),
    execute: (input, invocation) => safely('无法完成开局预设操作。', async () => {
      const signal = executeSignal(invocation);
      throwIfAborted(signal);
      return structural(runtime, input.expectedRevision, async (revision) => {
        // Read after the coordinator has flushed human edits, then CAS the
        // existing collection. Other presets and their order remain intact.
        const loaded = await abortableRead(runtime.api.getOpeningPresets(runtime.draftId), signal);
        requireCurrentDraftRevision(runtime, loaded.revision);
        const value = collectionSchema.parse(loaded);
        let entryId: string | undefined;
        if (input.action === 'create') {
          if (value.openingPresetOrder.length >= OPENING_PRESETS_PER_PACKAGE) throw new WorkshopWebMcpError(
            'OPENING_PRESET_LIMIT', '已达到每个作品的开局预设数量上限。',
          );
          entryId = `entry_${uuidV7()}`;
          value.openingPresets[entryId] = input.value;
          value.openingPresetOrder.push(entryId);
        } else if (input.action === 'reorder') {
          const order = input.openingPresetOrder;
          if (order.length !== value.openingPresetOrder.length || new Set(order).size !== order.length
            || order.some(id => !Object.hasOwn(value.openingPresets, id))) throw new WorkshopWebMcpError(
            'INVALID_PRESET_ORDER', '请恰好列出全部现有预设 ID，不得重复或遗漏。',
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
        const result = await runtime.api.saveOpeningPresets(runtime.draftId, revision, value);
        const path = editorPath(runtime.draftId, 'opening-presets');
        return {
          revision: result.revision, changed: result.changed, action: input.action, ...(entryId ? { entryId } : {}),
          editorPath: entryId && input.action !== 'delete'
            ? `${path}?${new URLSearchParams({ preset: entryId })}` : path,
        };
      }, ['opening-presets']);
    }),
  });
}
