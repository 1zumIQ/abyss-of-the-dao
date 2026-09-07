'use client';

import { createWebMcpTool } from '@daoyuan/webmcp/registration';
import { z } from 'zod';

import { publicReleaseRelationItemSchemaV1 } from '@/modules/registry/domain/contracts';

import {
  abortableRead, editorPath, expectedDraftRevisionSchema, executeSignal,
  mutationToolAnnotations, readToolAnnotations, requireCurrentDraftRevision,
  safely, structural, throwIfAborted, type DraftToolRuntime,
} from './draft-tool-runtime';

const previewSchema = z.strictObject({ action: z.literal('preview') });
const targetIdSchema = publicReleaseRelationItemSchemaV1.shape.targetId.describe('要管理的已发布 MOD/DLC 或组件 ID，可用 search_registry_targets 查找。');
const managementSchema = z.discriminatedUnion('action', [
  previewSchema,
  z.strictObject({
    action: z.literal('set'), expectedRevision: expectedDraftRevisionSchema,
    targetId: targetIdSchema, range: publicReleaseRelationItemSchemaV1.shape.range.describe('依赖的 SemVer 范围，例如 ^5.3.0；已有依赖会更新为该范围。'),
  }),
  z.strictObject({ action: z.literal('remove'), expectedRevision: expectedDraftRevisionSchema, targetId: targetIdSchema }),
]);

export function createDependenciesTool(runtime: DraftToolRuntime) {
  const editable = runtime.mutationToolsEnabled && runtime.editor.permissions.canEdit;
  return createWebMcpTool({
    name: 'daoyuan.workshop.manage_dependencies',
    title: '管理 MOD 依赖',
    description: editable
      ? '添加、修改或移除当前 MOD 的依赖，也可预览已保存依赖与冲突的兼容性。读取当前依赖用 inspect_draft（view=relations）。修改前会保存用户尚未保存的编辑，并保留其它依赖和全部冲突设置；preview 只检查已保存内容。'
      : '预览已保存依赖与冲突的兼容性，返回兼容的道渊版本及问题。当前草稿不可编辑，仅提供 preview。',
    inputSchema: editable ? managementSchema : previewSchema,
    annotations: editable ? mutationToolAnnotations() : readToolAnnotations(),
    execute: (input, invocation) => safely('无法完成 MOD 依赖操作。', async () => {
      const signal = executeSignal(invocation);
      throwIfAborted(signal);
      if (input.action === 'preview') {
        const preview = await abortableRead(runtime.api.getDraftResolutionPreview(runtime.draftId), signal);
        requireCurrentDraftRevision(runtime, preview.revision);
        return preview;
      }
      return structural(runtime, input.expectedRevision, async (revision) => {
        const loaded = await abortableRead(runtime.api.getRelationsSection(runtime.draftId), signal);
        requireCurrentDraftRevision(runtime, loaded.revision);
        const dependencies = { ...loaded.dependencies };
        if (input.action === 'set') dependencies[input.targetId] = input.range;
        else delete dependencies[input.targetId];
        throwIfAborted(signal);
        const result = await runtime.api.saveRelationsSection(runtime.draftId, revision, {
          dependencies, conflicts: loaded.conflicts,
        });
        return { ...result, action: input.action, targetId: input.targetId, editorPath: editorPath(runtime.draftId, 'relations') };
      }, ['relations']);
    }),
  });
}
