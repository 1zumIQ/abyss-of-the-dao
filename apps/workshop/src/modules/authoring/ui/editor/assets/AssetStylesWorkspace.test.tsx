/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  WorkshopAuthoringAssetDescriptorV1,
  WorkshopAuthoringAssetsReadModelV1,
  WorkshopAuthoringStyleListV1,
} from '@/modules/authoring/domain';

import { DraftEditorProvider } from '../../state';
import { AssetStylesWorkspace } from './AssetStylesWorkspace';

const api = vi.hoisted(() => ({
  reorderStyles: vi.fn(),
  uploadAndAttachImage: vi.fn(),
}));

vi.mock('../../api/assets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/assets')>()),
  reorderStyles: api.reorderStyles,
}));
vi.mock('../../api/image-upload', () => ({
  uploadAndAttachImage: api.uploadAndAttachImage,
}));
vi.mock('../AuthoringIssues', () => ({ useAuthoringFieldIssues: () => [] }));

const draftId = '019f7920-0000-7000-8000-000000000001';
const assets = {
  draftId,
  revision: 1,
  assets: [],
} satisfies WorkshopAuthoringAssetsReadModelV1;
const styles = {
  draftId,
  revision: 1,
  styles: [
    { path: 'assets/a.css', byteLength: 1, order: 0 },
    { path: 'assets/b.css', byteLength: 1, order: 1 },
    { path: 'assets/c.css', byteLength: 1, order: 2 },
  ],
} satisfies WorkshopAuthoringStyleListV1;

function assetDescriptor(input: Readonly<{
  assetId: string;
  label: string;
  path: string;
}>): WorkshopAuthoringAssetDescriptorV1 {
  return {
    assetId: input.assetId,
    label: input.label,
    path: input.path,
    source: 'draft_private',
    mimeType: 'image/webp',
    width: 800,
    height: 1200,
    byteLength: 1024,
    previewTarget: {
      kind: 'draft_asset',
      draftId,
      assetId: input.assetId,
      contentVersion: 'ab'.repeat(32),
    },
  };
}

const libraryAssets = {
  draftId,
  revision: 1,
  assets: [
    assetDescriptor({
      assetId: 'asset_019f7920-0000-7000-8000-0000000000a1',
      label: '角色主肖像',
      path: 'assets/portrait.webp',
    }),
    assetDescriptor({
      assetId: 'asset_019f7920-0000-7000-8000-0000000000a2',
      label: '场景底图',
      path: 'assets/scene.webp',
    }),
    assetDescriptor({
      assetId: 'asset_019f7920-0000-7000-8000-0000000000a3',
      label: '封面',
      path: 'assets/cover.webp',
    }),
  ],
} satisfies WorkshopAuthoringAssetsReadModelV1;

describe('AssetStylesWorkspace asset library', () => {
  it('renders every asset card with preview, actions, and stable focus ids', async () => {
    render(
      <DraftEditorProvider draftId={draftId} revision={1}>
        <AssetStylesWorkspace assets={libraryAssets} editable selectedStyle={null} styles={styles} />
      </DraftEditorProvider>,
    );
    // AssetGallery 在微任务里激活窗口虚拟器;jsdom 无布局,激活后仍停在首屏静态栅格。
    await act(async () => { await Promise.resolve(); });

    expect(screen.getByText('角色主肖像')).toBeInTheDocument();
    expect(screen.getByText('场景底图')).toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: '角色主肖像' })).toHaveLength(1);
    // 编辑导航依赖这些 DOM id 落焦,必须随布局重构保持稳定。
    expect(document.getElementById('authoring-asset-asset_019f7920-0000-7000-8000-0000000000a1')).not.toBeNull();
    expect(document.getElementById('authoring-asset-asset_019f7920-0000-7000-8000-0000000000a1-rename')).not.toBeNull();
    expect(screen.getAllByRole('button', { name: '更改路径' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: '删除' })).toHaveLength(2);
    expect(screen.getByText('在“基本信息”中管理封面')).toBeInTheDocument();
  });

  it('keeps the full library static when an editor focus target is present', async () => {
    const manyAssets = {
      draftId,
      revision: 1,
      assets: Array.from({ length: 15 }, (_, index) => assetDescriptor({
        assetId: `asset_019f7920-0000-7000-8000-0000000000${(index + 16).toString(16).padStart(2, '0')}`,
        label: `图片 ${index + 1}`,
        path: `assets/image-${index + 1}.webp`,
      })),
    } satisfies WorkshopAuthoringAssetsReadModelV1;
    render(
      <DraftEditorProvider draftId={draftId} revision={1}>
        <AssetStylesWorkspace
          assets={manyAssets}
          editable
          selectedAssetId="asset_019f7920-0000-7000-8000-000000000017"
          selectedStyle={null}
          styles={styles}
        />
      </DraftEditorProvider>,
    );
    await act(async () => { await Promise.resolve(); });

    // 落焦目标在虚拟化模式下不会挂载(jsdom 中虚拟器不激活,静态回退只给首屏 12 张);
    // 深链进入时必须全量渲染,保证任意位置的卡片都能在 DOM 中落焦。
    expect(screen.getAllByRole('img')).toHaveLength(15);
    expect(document.getElementById('authoring-asset-asset_019f7920-0000-7000-8000-000000000017')).not.toBeNull();
  });
});

describe('AssetStylesWorkspace style ordering', () => {
  beforeEach(() => {
    api.reorderStyles.mockReset();
    api.reorderStyles.mockImplementation(async (input: Readonly<{
      expectedRevision: number;
    }>) => ({ revision: input.expectedRevision + 1, changed: true }));
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('exposes reorder failure and restores the saved order', async () => {
    api.reorderStyles.mockRejectedValue(new Error('Offline'));
    render(
      <DraftEditorProvider draftId={draftId} revision={1}>
        <AssetStylesWorkspace assets={assets} editable selectedStyle={null} styles={styles} />
      </DraftEditorProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: '下移 assets/a.css' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '查看图片与样式错误' })); });
    expect(screen.getByRole('dialog', { name: '图片与样式错误' })).toHaveTextContent('已还原');
    expect(screen.getByRole('button', { name: '上移 assets/a.css' })).toBeDisabled();
  });

  it('saves only the final CSS order ten seconds after the latest move', async () => {
    render(
      <DraftEditorProvider draftId={draftId} revision={1}>
        <AssetStylesWorkspace
          assets={assets}
          editable
          selectedStyle={null}
          styles={styles}
        />
      </DraftEditorProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: '下移 assets/a.css' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    fireEvent.click(screen.getByRole('button', { name: '下移 assets/a.css' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9_999);
    });

    expect(api.reorderStyles).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(api.reorderStyles).toHaveBeenCalledOnce();
    expect(api.reorderStyles).toHaveBeenCalledWith({
      draftId,
      expectedRevision: 1,
      styleOrder: ['assets/b.css', 'assets/c.css', 'assets/a.css'],
    });
  });
});


describe('AssetStylesWorkspace upload feedback', () => {
  it.each(['success', 'failure'] as const)('keeps upload feedback on the button until %s', async (outcome) => {
    let reportProgress: ((percentage: number) => void) | undefined;
    let resolveUpload!: (value: { attached: { revision: number } }) => void;
    let rejectUpload!: (error: Error) => void;
    api.uploadAndAttachImage.mockImplementationOnce((input: {
      onProgress: (percentage: number) => void;
    }) => {
      reportProgress = input.onProgress;
      return new Promise((resolve, reject) => {
        resolveUpload = resolve;
        rejectUpload = reject;
      });
    });
    render(
      <DraftEditorProvider draftId={draftId} revision={1}>
        <AssetStylesWorkspace assets={assets} editable selectedStyle={null} styles={styles} />
      </DraftEditorProvider>,
    );
    fireEvent.change(screen.getByRole('textbox', { name: '图片名称' }), {
      target: { value: '封面' },
    });
    fireEvent.drop(screen.getByRole('button', { name: '选择、拖拽或粘贴图片' }), {
      dataTransfer: { files: [new File(['image'], 'cover.webp', { type: 'image/webp' })] },
    });
    const upload = screen.getByRole('button', { name: '上传图片' });
    fireEvent.click(upload);
    await waitFor(() => expect(reportProgress).toBeDefined());
    expect(upload).toBeDisabled();
    expect(upload).toHaveAttribute('aria-busy', 'true');
    act(() => reportProgress?.(42));
    expect(within(upload).getByRole('status')).toHaveTextContent('42%');
    act(() => reportProgress?.(100));
    expect(within(upload).getByRole('status')).toHaveTextContent('正在处理图片');

    await act(async () => {
      if (outcome === 'success') resolveUpload({ attached: { revision: 2 } });
      else rejectUpload(new Error('Offline'));
    });
    expect(upload).toHaveAttribute('aria-busy', 'false');
    expect(within(upload).queryByRole('status')).not.toBeInTheDocument();
    if (outcome === 'success') {
      expect(screen.getByText('图片已上传。')).toBeInTheDocument();
      expect(upload).toBeDisabled();
    } else {
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(upload).toBeEnabled();
    }
  });
});
