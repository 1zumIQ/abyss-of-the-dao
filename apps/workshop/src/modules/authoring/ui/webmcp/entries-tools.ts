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
  expectedDraftRevisionSchema,
  executeSignal,
  invalidateRemovedTarget,
  mutationToolAnnotations,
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
    expectedRevision: expectedDraftRevisionSchema,
    type: z.enum(['worldbook', 'character']),
    label: worldbookEntityDisplayNameSchemaV1,
  }),
  z.strictObject({
    action: z.literal('create'),
    expectedRevision: expectedDraftRevisionSchema,
    type: z.literal('regex'),
    label: displayLabelSchema,
  }),
]);

const manageEntriesInputSchema = z.union([
  createEntryActionSchema,
  z.strictObject({
    action: z.literal('import'),
    expectedRevision: expectedDraftRevisionSchema,
    mode: tavernJsonImportModeSchemaV1.describe(
      'append 追加条目；replace 先移除草稿中的全部现有条目，再导入新条目。',
    ),
    tavernJson: z.string().describe('要导入的完整 Tavern 世界书或正则 JSON 文本。'),
  }),
  z.strictObject({
    action: z.literal('convert'),
    expectedRevision: expectedDraftRevisionSchema,
    entryId: entryIdSchema.describe('要转换的条目 ID，可从 inspect_draft（view=entries）获取。'),
    targetType: z.enum(['worldbook', 'character'])
      .describe('转换后的条目类型；只支持世界书与人物条目互转。'),
  }),
  z.strictObject({
    action: z.literal('reorder'),
    expectedRevision: expectedDraftRevisionSchema,
    worldbookOrder: z.array(entryIdSchema)
      .describe('按目标顺序列出全部 worldbook 和 character 条目的 entryId，每个恰好一次。'),
    regexOrder: z.array(entryIdSchema)
      .describe('按目标顺序列出全部 regex 条目的 entryId，每个恰好一次。'),
  }),
  z.strictObject({
    action: z.literal('delete'),
    expectedRevision: expectedDraftRevisionSchema,
    entryId: entryIdSchema.describe('要删除的条目 ID，可从 inspect_draft（view=entries）获取。'),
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
          '无法导入这份 Tavern JSON，请根据返回的问题列表检查内容。',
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
    description: '创建、导入、转换、排序或删除草稿条目。开始创作前先阅读 read_authoring_guide。覆盖导入会替换全部现有条目，删除会移除所选条目及其内容。执行前会先保存用户尚未保存的编辑。',
    inputSchema: manageEntriesInputSchema,
    annotations: mutationToolAnnotations(),
    execute: (input, invocation) => safely(
      '无法完成草稿条目操作。',
      () => manageEntries(runtime, input, executeSignal(invocation)),
    ),
  });
}
