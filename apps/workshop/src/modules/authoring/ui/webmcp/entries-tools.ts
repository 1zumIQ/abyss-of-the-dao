'use client';

import { createWebMcpTool, type WebMcpTool } from '@daoyuan/webmcp/registration';
import { z } from 'zod';

import {
  parseTavernJsonImport,
  tavernJsonImportModeSchemaV1,
} from '@/modules/authoring/domain/tavern-json-import';
import {
  displayLabelSchema,
  entryIdSchema,
} from '@/modules/content/domain/primitives';
import { worldbookEntityDisplayNameSchemaV1 } from '@/modules/content/domain';

import {
  currentBindingFor,
  editorPath,
  entryEditorPath,
  executeSignal,
  invalidateRemovedTarget,
  mutationToolAnnotations,
  nonnegativeSafeIntegerSchema,
  safely,
  structural,
  throwIfAborted,
  WorkshopWebMcpError,
  type DraftToolRuntime,
} from './draft-tool-runtime';
import { readEntries } from './inspect-current-tools';

const createEntryActionSchema = z.discriminatedUnion('type', [
  z.strictObject({
    action: z.literal('create'),
    expectedRevision: nonnegativeSafeIntegerSchema,
    type: z.enum(['worldbook', 'character']),
    label: worldbookEntityDisplayNameSchemaV1,
  }),
  z.strictObject({
    action: z.literal('create'),
    expectedRevision: nonnegativeSafeIntegerSchema,
    type: z.literal('regex'),
    label: displayLabelSchema,
  }),
]);

const manageEntriesInputSchema = z.union([
  createEntryActionSchema,
  z.strictObject({
    action: z.literal('import'),
    expectedRevision: nonnegativeSafeIntegerSchema,
    mode: tavernJsonImportModeSchemaV1.describe(
      'append 追加条目；replace 先移除草稿中的全部现有条目，再导入新条目。',
    ),
    tavernJson: z.string().describe('要导入的完整 Tavern 世界书或正则 JSON 文本。'),
  }),
  z.strictObject({
    action: z.literal('convert'),
    expectedRevision: nonnegativeSafeIntegerSchema,
    entryId: entryIdSchema,
    targetType: z.enum(['worldbook', 'character']),
  }),
  z.strictObject({
    action: z.literal('reorder'),
    expectedRevision: nonnegativeSafeIntegerSchema,
    worldbookOrder: z.array(entryIdSchema)
      .describe('按目标顺序列出全部 worldbook 和 character 条目的 entryId，每个恰好一次。'),
    regexOrder: z.array(entryIdSchema)
      .describe('按目标顺序列出全部 regex 条目的 entryId，每个恰好一次。'),
  }),
  z.strictObject({
    action: z.literal('delete'),
    expectedRevision: nonnegativeSafeIntegerSchema,
    entryId: entryIdSchema,
  }),
]);

async function manageEntries(
  runtime: DraftToolRuntime,
  input: z.infer<typeof manageEntriesInputSchema>,
  signal: AbortSignal,
) {
  throwIfAborted(signal);
  switch (input.action) {
    case 'create': {
      const result = await structural(
        runtime,
        input.expectedRevision,
        (expectedRevision) => runtime.api.createEntry({
          draftId: runtime.draftId,
          expectedRevision,
          type: input.type,
          label: input.label,
        }),
        ['entries'],
      );
      return {
        action: input.action,
        revision: result.revision,
        changed: result.changed,
        entryId: result.entryId,
        editorPath: entryEditorPath(runtime.draftId, result.entryId),
      };
    }
    case 'import': {
      const entries = await readEntries(runtime, signal);
      const preview = parseTavernJsonImport(input.tavernJson, {
        mode: input.mode,
        existingEntries: entries.entries.map((entry) => ({
          type: entry.type,
          localId: entry.localId,
        })),
      });
      if (!preview.canImport) {
        throw new WorkshopWebMcpError(
          'INVALID_TAVERN_IMPORT',
          'Tavern JSON 未通过现有 Workshop 导入检查。',
          {
            format: preview.format,
            counts: preview.counts,
            issues: preview.issues,
          },
        );
      }
      throwIfAborted(signal);
      const result = await structural(
        runtime,
        input.expectedRevision,
        (expectedRevision) => runtime.api.importEntries({
          draftId: runtime.draftId,
          expectedRevision,
          mode: input.mode,
          entries: preview.entries,
        }),
        ['entries'],
      );
      if (input.mode === 'replace') invalidateRemovedTarget(runtime, 'entry');
      return {
        action: input.action,
        mode: input.mode,
        importedCount: preview.entries.length,
        revision: result.revision,
        changed: result.changed,
        editorPath: editorPath(runtime.draftId, 'entries'),
      };
    }
    case 'convert': {
      const binding = currentBindingFor(runtime, 'entry', input.entryId);
      const result = await structural(
        runtime,
        input.expectedRevision,
        (expectedRevision) => runtime.api.convertEntry({
          draftId: runtime.draftId,
          entryId: input.entryId,
          expectedRevision,
          targetType: input.targetType,
        }),
        ['entries', ...(binding ? [binding.sectionId] : [])],
      );
      return {
        action: input.action,
        targetType: input.targetType,
        entryId: input.entryId,
        revision: result.revision,
        changed: result.changed,
        editorPath: entryEditorPath(runtime.draftId, input.entryId),
      };
    }
    case 'reorder': {
      const result = await structural(
        runtime,
        input.expectedRevision,
        (expectedRevision) => runtime.api.reorderEntries({
          draftId: runtime.draftId,
          expectedRevision,
          worldbookOrder: input.worldbookOrder,
          regexOrder: input.regexOrder,
        }),
        ['entries'],
      );
      return {
        action: input.action,
        revision: result.revision,
        changed: result.changed,
        editorPath: editorPath(runtime.draftId, 'entries'),
      };
    }
    case 'delete': {
      const binding = currentBindingFor(runtime, 'entry', input.entryId);
      const result = await structural(
        runtime,
        input.expectedRevision,
        (expectedRevision) => runtime.api.deleteEntry({
          draftId: runtime.draftId,
          entryId: input.entryId,
          expectedRevision,
        }),
        ['entries'],
      );
      if (binding) invalidateRemovedTarget(runtime, 'entry', input.entryId);
      return {
        action: input.action,
        entryId: input.entryId,
        revision: result.revision,
        changed: result.changed,
        editorPath: editorPath(runtime.draftId, 'entries'),
      };
    }
  }
}

export function createEntriesTool(runtime: DraftToolRuntime): WebMcpTool | null {
  if (!runtime.mutationToolsEnabled || !runtime.editor.permissions.canEdit) return null;
  return createWebMcpTool({
    name: 'daoyuan.workshop.manage_entries',
    title: '管理草稿条目',
    description: '先用 inspect_draft（view=entries）读取条目列表与 revision，将 revision 填入 expectedRevision，所需 entryId 从列表取得。可创建条目、导入 Tavern JSON、在 worldbook 与 character 间转换、完整排序或删除；replace 导入会替换全部现有条目，删除会移除所选条目及内容。操作会先保存待保存的手动输入，再保存变更并返回 editorPath，新建时还会返回 entryId。',
    inputSchema: manageEntriesInputSchema,
    annotations: mutationToolAnnotations(),
    execute: (input, invocation) => safely(
      '无法完成草稿条目操作。',
      () => manageEntries(runtime, input, executeSignal(invocation)),
    ),
  });
}
