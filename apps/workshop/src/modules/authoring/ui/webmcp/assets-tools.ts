'use client';

import { createWebMcpTool, type WebMcpTool } from '@daoyuan/webmcp/registration';
import { z } from 'zod';

import { WORKSHOP_COVER_ASSET_PATH } from '@/modules/assets/domain/contracts';
import { assetPathSchemaV1 } from '@/modules/content/domain/manifest';
import { assetIdSchema } from '@/modules/content/domain/primitives';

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
    assetId: assetIdSchema.describe('要重命名的图片 ID，可从 inspect_draft（view=assets）获取。'),
    path: assetPathSchemaV1.describe('图片的新路径，例如 assets/portrait.webp。'),
  }),
  z.strictObject({
    action: z.literal('delete'),
    expectedRevision: expectedDraftRevisionSchema,
    assetId: assetIdSchema.describe('要删除的普通图片 ID，可从 inspect_draft（view=assets）获取。'),
  }),
  z.strictObject({
    action: z.literal('delete_cover').describe('移除当前封面及其引用。'),
    expectedRevision: expectedDraftRevisionSchema,
    assetId: assetIdSchema.describe('当前封面图片的 ID，可从 inspect_draft（view=assets）获取。'),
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
      '当前草稿中没有这张图片，请重新读取图片列表。',
    );
  }
  throwIfAborted(signal);
  if (input.action !== 'delete_cover' && target.path === WORKSHOP_COVER_ASSET_PATH) {
    throw new WorkshopWebMcpError(
      'USE_DELETE_COVER_ACTION',
      '移除封面请使用 delete_cover；封面不支持重命名。',
    );
  }
  if (input.action === 'delete_cover' && target.path !== WORKSHOP_COVER_ASSET_PATH) {
    throw new WorkshopWebMcpError(
      'ASSET_IS_NOT_COVER',
      '所选图片不是当前封面；删除普通图片请使用 delete。',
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

export function createAssetsTools(runtime: DraftToolRuntime): WebMcpTool[] {
  if (!runtime.mutationToolsEnabled || !runtime.editor.permissions.canEdit) return [];
  return [
    createWebMcpTool({
      name: 'daoyuan.workshop.manage_assets',
      title: '管理草稿中的已有图片',
      description: '重命名或删除草稿中已有的图片，并同步更新或移除相关引用。封面只支持删除，不支持重命名。执行前会先保存用户尚未保存的编辑。',
      inputSchema: manageAssetsInputSchema,
      annotations: mutationToolAnnotations(),
      execute: (input, invocation) => safely(
        '无法完成草稿图片操作。',
        () => manageAssets(runtime, input, executeSignal(invocation)),
      ),
    }),
  ];
}
