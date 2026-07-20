/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';
import { workshopPreviewWorkerViewStateSchemaV1 } from '@/modules/local-preview/worker';

import { LocalPreviewWorkspaceView } from './LocalPreviewWorkspace';

const INITIAL_STATE = workshopPreviewWorkerViewStateSchemaV1.parse({
  analysis: {
    status: 'no-verdict',
    verdict: null,
    reason: 'pending-card-context',
  },
  readOnly: false,
  card: null,
  installedReleases: [],
  packageIntents: [],
  locks: 0,
  exclusions: 0,
  undoDepth: 0,
  closure: null,
  transition: 'registry-ready',
});

const CARD_STATE = workshopPreviewWorkerViewStateSchemaV1.parse({
  analysis: {
    status: 'no-verdict',
    verdict: null,
    reason: 'solver-not-implemented',
  },
  readOnly: false,
  card: {
    status: 'exact',
    coverage: 'partial',
    coreVersion: '5.2.0',
    managedEntries: {
      exact: 7,
      modified: 2,
      ambiguous: 1,
      unmatched: 0,
    },
    diagnostics: [],
  },
  installedReleases: [{
    packageId: 'mod:pub_v1_example.snow',
    version: '1.2.3',
    status: 'available',
    diagnostics: [],
  }],
  packageIntents: [{
    packageId: 'dlc:daoyuan.winter',
    operation: 'pin',
    version: '2.0.0',
  }],
  locks: 1,
  exclusions: 0,
  undoDepth: 1,
  closure: null,
  transition: 'intent-updated',
});

function createPreview(
  state = INITIAL_STATE,
  source: WorkshopPreviewContextValue['registrySnapshotSource'] = 'current',
) {
  const actions = {
    start: vi.fn(async () => true),
    importCardFile: vi.fn(async () => true),
    setPackageIntent: vi.fn(async () => true),
    undo: vi.fn(async () => true),
    hydrateReleaseDocuments: vi.fn(async () => true),
  };
  return {
    actions,
    value: {
      actions,
      error: null,
      registrySnapshotSource: source,
      state,
    } satisfies WorkshopPreviewContextValue,
  };
}

describe('LocalPreviewWorkspace', () => {
  beforeEach(() => vi.clearAllMocks());

  it('starts as an anonymous in-memory file shell without saved configuration UI', () => {
    const preview = createPreview();
    render(<LocalPreviewWorkspaceView preview={preview.value} />);

    expect(screen.getByLabelText('选择 JSON 文件')).toBeEnabled();
    expect(screen.getByText('正文不发送网络请求')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '当前没有可显示的包或组件' }))
      .toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '当前没有准备中的调整' }))
      .toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/Discord|配额|保存配置|创建配置/u);
  });

  it('passes the selected File directly to the shared local session', async () => {
    const preview = createPreview();
    render(<LocalPreviewWorkspaceView preview={preview.value} />);
    const input = screen.getByLabelText('选择 JSON 文件');
    const file = new File(['{}'], '桃幽.json', { type: 'application/json' });
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: { 0: file, length: 1, item: () => file },
    });

    fireEvent.change(input);

    await waitFor(() => {
      expect(preview.actions.importCardFile).toHaveBeenCalledWith(file);
    });
    expect(preview.actions.importCardFile).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('已读取：桃幽.json')).toBeInTheDocument();
  });

  it('keeps non-projected graph and diff state explicitly without inventing a verdict', () => {
    const preview = createPreview(CARD_STATE);
    render(<LocalPreviewWorkspaceView preview={preview.value} />);

    expect(screen.getByText('已识别角色卡')).toBeInTheDocument();
    expect(screen.getByText('依赖关系详情尚未准备完成')).toBeInTheDocument();
    expect(screen.getByText('详细差异正在准备')).toBeInTheDocument();
    expect(screen.getAllByText('尚无结论').length).toBeGreaterThan(0);
    expect(screen.queryByText('当前没有准备中的调整')).not.toBeInTheDocument();
    expect(screen.queryByText('检查通过')).not.toBeInTheDocument();
  });

  it('undoes through the shared session and warns when using last-known-good content', () => {
    const preview = createPreview(CARD_STATE, 'last-known-good');
    render(<LocalPreviewWorkspaceView preview={preview.value} />);

    expect(screen.getByText('暂时无法检查更新，正在使用上次成功读取的内容。'))
      .toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '撤销上次调整' }));
    expect(preview.actions.undo).toHaveBeenCalledTimes(1);
  });

  it('disables file replacement and undo when the session becomes read-only', () => {
    const preview = createPreview(workshopPreviewWorkerViewStateSchemaV1.parse({
      ...CARD_STATE,
      analysis: {
        status: 'no-verdict',
        verdict: null,
        reason: 'snapshot-expired',
      },
      readOnly: true,
    }));
    render(<LocalPreviewWorkspaceView preview={preview.value} />);

    expect(screen.getByLabelText('刷新后重新选择')).toBeDisabled();
    expect(screen.getByRole('button', { name: '撤销上次调整' })).toBeDisabled();
  });
});
