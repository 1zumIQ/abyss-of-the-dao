'use client';

import { createWebMcpTool, type WebMcpTool } from '@daoyuan/webmcp/registration';
import { z } from 'zod';

import { WORKSHOP_COVER_ASSET_PATH } from '@/modules/assets/domain/contracts';
import { assetPathSchemaV1 } from '@/modules/content/domain/manifest';
import { assetIdSchema, normalizedTextSchema } from '@/modules/content/domain/primitives';

import {
  currentBindingFor,
  draftStylePathSchemaV1,
  editorPath,
  executeSignal,
  invalidateRemovedTarget,
  mutationToolAnnotations,
  nonnegativeSafeIntegerSchema,
  safely,
  structural,
  styleEditorPath,
  throwIfAborted,
  WorkshopWebMcpError,
  type DraftToolRuntime,
} from './draft-tool-runtime';
import { readAssets } from './inspect-current-tools';

const manageStylesInputSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('create'),
    expectedRevision: nonnegativeSafeIntegerSchema,
    path: draftStylePathSchemaV1,
    content: normalizedTextSchema.default(''),
  }),
  z.strictObject({
    action: z.literal('reorder'),
    expectedRevision: nonnegativeSafeIntegerSchema,
    styleOrder: z.array(draftStylePathSchemaV1)
      .describe('按目标顺序列出全部现有样式的 path，每个恰好一次。'),
  }),
  z.strictObject({
    action: z.literal('delete'),
    expectedRevision: nonnegativeSafeIntegerSchema,
    path: draftStylePathSchemaV1,
  }),
]);

const manageAssetsInputSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('rename'),
    expectedRevision: nonnegativeSafeIntegerSchema,
    assetId: assetIdSchema,
    path: assetPathSchemaV1,
  }),
  z.strictObject({
    action: z.literal('delete'),
    expectedRevision: nonnegativeSafeIntegerSchema,
    assetId: assetIdSchema,
  }),
  z.strictObject({
    action: z.literal('delete_cover'),
    expectedRevision: nonnegativeSafeIntegerSchema,
    assetId: assetIdSchema,
  }),
]);

async function manageStyles(
  runtime: DraftToolRuntime,
  input: z.infer<typeof manageStylesInputSchema>,
) {
  switch (input.action) {
    case 'create': {
      const result = await structural(
        runtime,
        input.expectedRevision,
        (expectedRevision) => runtime.api.createStyle({
          draftId: runtime.draftId,
          expectedRevision,
          path: input.path,
          content: input.content,
        }),
        ['style-list'],
      );
      return {
        action: input.action,
        path: input.path,
        revision: result.revision,
        changed: result.changed,
        editorPath: styleEditorPath(runtime.draftId, input.path),
      };
    }
    case 'reorder': {
      const result = await structural(
        runtime,
        input.expectedRevision,
        (expectedRevision) => runtime.api.reorderStyles({
          draftId: runtime.draftId,
          expectedRevision,
          styleOrder: input.styleOrder,
        }),
        ['style-list'],
      );
      return {
        action: input.action,
        revision: result.revision,
        changed: result.changed,
        editorPath: editorPath(runtime.draftId, 'assets'),
      };
    }
    case 'delete': {
      const binding = currentBindingFor(runtime, 'style', input.path);
      const result = await structural(
        runtime,
        input.expectedRevision,
        (expectedRevision) => runtime.api.deleteStyle({
          draftId: runtime.draftId,
          expectedRevision,
          path: input.path,
        }),
        ['style-list'],
      );
      if (binding) invalidateRemovedTarget(runtime, 'style', input.path);
      return {
        action: input.action,
        path: input.path,
        revision: result.revision,
        changed: result.changed,
        editorPath: editorPath(runtime.draftId, 'assets'),
      };
    }
  }
}

function assetReferenceReloads(runtime: DraftToolRuntime): string[] {
  return Object.keys(runtime.coordinator.getSnapshot().sections).filter((sectionId) => (
    sectionId === 'assets'
    || sectionId === 'readme'
    || sectionId === 'style-list'
    || sectionId.startsWith('entry:')
    || sectionId.startsWith('style:')
  ));
}

async function manageAssets(
  runtime: DraftToolRuntime,
  input: z.infer<typeof manageAssetsInputSchema>,
  signal: AbortSignal,
) {
  const assets = await readAssets(runtime, signal);
  const target = assets.assets.find(({ assetId }) => assetId === input.assetId);
  if (!target) {
    throw new WorkshopWebMcpError(
      'ASSET_NOT_FOUND',
      '当前草稿中没有这个图片资源，请重新读取资源列表。',
    );
  }
  throwIfAborted(signal);
  if (input.action !== 'delete_cover' && target.path === WORKSHOP_COVER_ASSET_PATH) {
    throw new WorkshopWebMcpError(
      'USE_DELETE_COVER_ACTION',
      '封面只能使用明确的 delete_cover 动作删除，不能重命名或按普通资源删除。',
    );
  }
  if (input.action === 'delete_cover' && target.path !== WORKSHOP_COVER_ASSET_PATH) {
    throw new WorkshopWebMcpError(
      'ASSET_IS_NOT_COVER',
      'delete_cover 只接受当前封面资源。',
    );
  }
  switch (input.action) {
    case 'rename': {
      const result = await structural(
        runtime,
        input.expectedRevision,
        (expectedRevision) => runtime.api.renameAsset({
          draftId: runtime.draftId,
          assetId: input.assetId,
          expectedRevision,
          path: input.path,
        }),
        assetReferenceReloads(runtime),
      );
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
      const result = await structural(
        runtime,
        input.expectedRevision,
        (expectedRevision) => runtime.api.deleteAsset({
          draftId: runtime.draftId,
          assetId: input.assetId,
          expectedRevision,
        }),
        assetReferenceReloads(runtime),
      );
      return {
        action: input.action,
        assetId: result.assetId,
        revision: result.revision,
        changed: result.changed,
        editorPath: editorPath(runtime.draftId, 'assets'),
      };
    }
    case 'delete_cover': {
      const result = await structural(
        runtime,
        input.expectedRevision,
        (expectedRevision) => runtime.api.deleteCover({
          draftId: runtime.draftId,
          assetId: input.assetId,
          expectedRevision,
        }),
        assetReferenceReloads(runtime),
      );
      return {
        action: input.action,
        assetId: result.assetId,
        revision: result.revision,
        changed: result.changed,
        editorPath: editorPath(runtime.draftId, 'basic'),
      };
    }
  }
}

export function createStylesAssetsTools(runtime: DraftToolRuntime): WebMcpTool[] {
  if (!runtime.mutationToolsEnabled || !runtime.editor.permissions.canEdit) return [];
  return [
    createWebMcpTool({
      name: 'daoyuan.workshop.manage_styles',
      title: '管理草稿样式文件',
      description: '先用 inspect_draft（view=styles）取得 revision 和已有文件 path，将 revision 填入 expectedRevision。可创建 CSS 文件、按完整 styleOrder 调整顺序或删除指定文件及内容；操作会先保存待保存的手动输入，再保存变更并返回 editorPath。编辑已有样式正文，请打开对应分区后使用 read_current_section 和 update_current_section。',
      inputSchema: manageStylesInputSchema,
      annotations: mutationToolAnnotations(),
      execute: (input, invocation) => safely(
        '无法完成草稿样式操作。',
        async () => {
          throwIfAborted(executeSignal(invocation));
          return manageStyles(runtime, input);
        },
      ),
    }),
    createWebMcpTool({
      name: 'daoyuan.workshop.manage_assets',
      title: '管理草稿中的已有图片',
      description: '先用 inspect_draft（view=assets）取得 assetId 和 revision，将 revision 填入 expectedRevision。可重命名普通图片并同步修改引用，或删除普通图片及其引用；封面及其引用只能用 delete_cover 删除。操作会先保存待保存的手动输入，再保存变更，并返回 assetId、revision 和 editorPath。',
      inputSchema: manageAssetsInputSchema,
      annotations: mutationToolAnnotations(),
      execute: (input, invocation) => safely(
        '无法完成草稿图片操作。',
        () => manageAssets(runtime, input, executeSignal(invocation)),
      ),
    }),
  ];
}
