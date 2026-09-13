/** @vitest-environment jsdom */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@daoyuan/ui/popover';

import {
  MobileShell,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';
import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';
import {
  createEmptyLocalPreviewProjectionV1,
  type LocalPreviewProjectionV1,
} from '@/modules/local-preview/ui/view-model';
import { workshopPreviewWorkerCurrentViewStateSchema } from '@/modules/local-preview/worker';

import { WorkshopPreviewPanel } from './WorkshopPreviewPanel';
import { WorkshopPreviewPanelContent } from './WorkshopPreviewPanelContent';
import { workshopPreviewHeaderStats } from './presentation';

import { WorkshopNoticeRegion } from '@/modules/shell/ui/WorkshopNotice';

const renderWithNotices = (ui: Parameters<typeof render>[0]) => render(ui, { wrapper: WorkshopNoticeRegion });

const testState = vi.hoisted(() => ({
  pathname: '/workshop',
  embedMode: 'embed' as 'embed' | 'independent',
  preview: null as WorkshopPreviewContextValue | null,
  graphProjections: [] as unknown[],
  graphHeaderStats: [] as unknown[],
  graphCompactValues: [] as boolean[],
}));

vi.mock('@/modules/shell/ui/useWorkshopEmbedMode', () => ({
  useWorkshopEmbedMode: () => testState.embedMode,
}));

vi.mock('next/navigation', () => ({
  usePathname: () => testState.pathname,
}));

vi.mock('@/modules/local-preview/ui/session/WorkshopPreviewProvider', () => ({
  useWorkshopPreview: () => {
    if (!testState.preview) throw new Error('Missing preview fixture');
    return testState.preview;
  },
}));

vi.mock('./WorkshopPreviewGraphSurface', () => ({
  WorkshopPreviewGraphSurface: ({
    active,
    compact,
    headerStats,
    onSelectedNodeIdChange,
    projection,
  }: Readonly<{
    active: boolean;
    compact: boolean;
    headerStats: unknown;
    onSelectedNodeIdChange(nodeId: string | null): void;
    projection: unknown;
  }>) => {
    if (!active) return null;
    testState.graphProjections.push(projection);
    testState.graphHeaderStats.push(headerStats);
    testState.graphCompactValues.push(compact);
    return (
      <section aria-label="共享依赖图">
        <button
          onClick={() => onSelectedNodeIdChange('node-1')}
          type="button"
        >
          选择预览节点
        </button>
      </section>
    );
  },
}));

vi.mock('@/modules/local-preview/ui/components/LocalPreviewSelectedNodeInspector', () => ({
  LocalPreviewSelectedNodeInspector: ({
    selectedNodeId,
  }: Readonly<{ selectedNodeId: string | null }>) => (
    selectedNodeId ? <button type="button">节点详情操作</button> : null
  ),
}));

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

/** 空投影基础上构造已定判(阻塞)的图判定,用于验证按钮按判定显隐。 */
function invalidVerdictProjection(): LocalPreviewProjectionV1 {
  const base = createEmptyLocalPreviewProjectionV1('resolution-incomplete');
  const verdict = {
    status: 'verdict' as const,
    verdict: 'invalid' as const,
    reason: null,
    diagnosticCodes: [],
  };
  return {
    ...base,
    kind: 'resolved',
    capabilities: { repair: false, tavernApply: null },
    graph: { ...base.graph, verdict },
  } as LocalPreviewProjectionV1;
}

function createPreview(
  reason: 'pending-card-context' | 'resolution-incomplete' = 'pending-card-context',
  packageIntentDirection: WorkshopPreviewContextValue['state']['packageIntentDirection'] = null,
): WorkshopPreviewContextValue {
  const projection = {
    ...createEmptyLocalPreviewProjectionV1(reason),
    kind: reason === 'resolution-incomplete' ? 'actual-only' as const : 'empty' as const,
    capabilities: {
      repair: reason === 'resolution-incomplete',
      tavernApply: null,
    },
  };
  return {
    actions: {
      activateTavernBridge: vi.fn(async () => undefined),
      start: vi.fn(async () => true),
      importCardFile: vi.fn(async () => true),
      captureTavernSnapshot: vi.fn(async () => true),
      setPackageIntent: vi.fn(async () => true),
      repair: vi.fn(async () => 'applied' as const),
      undo: vi.fn(async () => true),
      resetChanges: vi.fn(async () => true),
      hydrateReleaseDocuments: vi.fn(async () => true),
      applyDirectSwitch: vi.fn(async () => true),
      selectComponent: vi.fn(async () => true),
      applyPackageContent: vi.fn(async () => true),
      prepareTavernApply: vi.fn(async () => null),
      applyTavernPrepared: vi.fn(async () => true),
      cancelTavernPrepared: vi.fn(async () => undefined),
    },
    localDetails: {
      loadNode: vi.fn(async () => {
        throw new Error('No preview node is selected by this panel fixture');
      }),
      loadEntryContent: vi.fn(async () => {
        throw new Error('No preview entry is selected by this panel fixture');
      }),
    },
    actionError: null,
    revision: 1,
    tavern: {
      bridge: { status: 'unavailable' },
      operation: { status: 'idle' },
      snapshotAvailable: false,
    },
    registry: {
      status: 'available',
      source: 'current',
      error: null,
    },
    state: workshopPreviewWorkerCurrentViewStateSchema.parse({
      analysis: {
        status: 'no-verdict',
        verdict: null,
        reason,
      },
      readOnly: false,
      card: {
        status: 'exact',
        coreVersion: '5.2.0',
      },
      undoDepth: 0,
      packageIntentDirection,
      projection,
    }),
  };
}

describe('WorkshopPreviewPanel', () => {
  beforeEach(() => {
    testState.pathname = '/workshop';
    testState.embedMode = 'embed';
    testState.preview = createPreview();
    testState.graphProjections.length = 0;
    testState.graphHeaderStats.length = 0;
    testState.graphCompactValues.length = 0;
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      value: 0,
      writable: true,
    });
  });

  it('counts removed actual packages from the canonical action selection', () => {
    const preview = createPreview();
    const state = {
      ...preview.state,
      projection: {
        ...preview.state.projection,
        kind: 'intent-overlay' as const,
        packages: [{
          packageId: 'dlc:daoyuan.removed',
          actualVersion: '1.0.0',
          proposedVersion: null,
          actual: true,
          proposed: false,
          hardPinned: false,
          intent: { operation: 'remove' as const, version: null },
        }],
      },
    };

    expect(workshopPreviewHeaderStats(state).slice(2)).toEqual([
      { label: '已安装', value: '1' },
      { label: '调整', value: '1' },
      { label: '锁定', value: '0' },
      { label: '移除', value: '1' },
    ]);
  });

  it('loads details on first expansion and shares the Worker projection', async () => {
    renderWithNotices(<WorkshopPreviewPanel />);
    await screen.findByRole('region', { name: '预览' });

    expect(screen.getByRole('region', { name: '预览' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '查看完整预览' }))
      .toHaveAttribute('href', '/workshop/configurations');
    const toggle = screen.getByRole('button', { name: '展开预览' });
    const controlledContent = document.getElementById(
      toggle.getAttribute('aria-controls') ?? '',
    );
    expect(controlledContent).toBeInTheDocument();
    expect(controlledContent).toHaveAttribute('hidden');
    expect(screen.queryByRole('region', { name: '共享依赖图' })).not.toBeInTheDocument();
    expect(testState.preview?.actions.start).not.toHaveBeenCalled();
    fireEvent.click(toggle);

    expect(testState.preview?.actions.start).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '收起预览' }))
      .toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByRole('region', { name: '共享依赖图' }))
      .toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: '查看完整预览' })).toHaveLength(1);
    expect(testState.graphProjections).toEqual([testState.preview?.state.projection]);
    expect(testState.graphCompactValues).toEqual([true]);
    expect(testState.graphHeaderStats).toEqual([[
      { label: '角色卡', value: '已读取' },
      { label: '核心', value: 'v5.2.0' },
      { label: '已安装', value: '0' },
      { label: '调整', value: '0' },
      { label: '锁定', value: '0' },
      { label: '移除', value: '0' },
    ]]);
    expect(screen.queryByLabelText('选择 JSON 文件')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '选择角色卡' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '选择图中的内容查看详情' }))
      .not.toBeInTheDocument();
    expect(screen.getAllByText('请选择角色卡').length).toBeGreaterThan(0);
    expect(document.body).not.toHaveTextContent(/检查通过|无冲突/u);
  });

  it('keeps inside interactions open and dismisses an outside pointer interaction', async () => {
    renderWithNotices(<><button type="button">面板外操作</button><WorkshopPreviewPanel /></>);
    fireEvent.click(screen.getByRole('button', { name: '展开预览' }));
    const graph = await screen.findByRole('region', { name: '共享依赖图' });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    fireEvent.pointerDown(graph, { pointerType: 'mouse' });
    expect(screen.getByRole('button', { name: '收起预览' })).toHaveAttribute('aria-expanded', 'true');

    fireEvent.pointerDown(screen.getByRole('button', { name: '面板外操作' }), { pointerType: 'mouse' });
    await waitFor(() => expect(screen.getByRole('button', { name: '展开预览' }))
      .toHaveAttribute('aria-expanded', 'false'));
    expect(screen.queryByRole('region', { name: '共享依赖图' })).not.toBeInTheDocument();
  });

  it('dismisses with Escape and returns focus to the preview toggle', async () => {
    renderWithNotices(<WorkshopPreviewPanel />);
    fireEvent.click(screen.getByRole('button', { name: '展开预览' }));
    await screen.findByRole('region', { name: '共享依赖图' });

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.getByRole('button', { name: '展开预览' })).toHaveFocus());
  });

  it('keeps portaled controls inside the preview and dismisses the topmost layer first', async () => {
    function PreviewWithMenu() {
      const [expanded, setExpanded] = useState(true);
      return <WorkshopPreviewPanelContent
        expanded={expanded}
        onExpandedChange={setExpanded}
        preview={testState.preview!}
        applyAction={<Popover>
          <PopoverTrigger asChild><button type="button">面板内菜单</button></PopoverTrigger>
          <PopoverContent><button type="button">菜单操作</button></PopoverContent>
        </Popover>}
      />;
    }
    renderWithNotices(<PreviewWithMenu />);
    await screen.findByRole('region', { name: '共享依赖图' });
    fireEvent.click(screen.getByRole('button', { name: '面板内菜单' }));
    const menuAction = await screen.findByRole('button', { name: '菜单操作' });
    fireEvent.pointerDown(menuAction, { pointerType: 'mouse' });
    fireEvent.click(menuAction);
    expect(screen.getByRole('button', { name: '收起预览' })).toBeInTheDocument();

    fireEvent.keyDown(menuAction, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('button', { name: '菜单操作' })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: '收起预览' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.getByRole('button', { name: '展开预览' })).toHaveFocus());
  });

  it('expands only when a package intent broadcast installs something', async () => {
    const rendered = renderWithNotices(<WorkshopPreviewPanel />);
    await screen.findByRole('region', { name: '预览' });
    expect(screen.getByRole('button', { name: '展开预览' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    // Idempotent intent broadcasts carry no direction and change nothing.
    testState.preview = createPreview();
    rendered.rerender(<WorkshopPreviewPanel />);
    expect(screen.getByRole('button', { name: '展开预览' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    // Uninstall-direction broadcasts (卸载/取消安装) never force the panel open.
    testState.preview = createPreview(
      'pending-card-context',
      'uninstall',
    );
    rendered.rerender(<WorkshopPreviewPanel />);
    expect(screen.getByRole('button', { name: '展开预览' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    testState.preview = createPreview(
      'pending-card-context',
      'install',
    );
    rendered.rerender(<WorkshopPreviewPanel />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '收起预览' })).toHaveAttribute(
        'aria-expanded',
        'true',
      );
    });

    // An uninstall broadcast never collapses an already-expanded panel either.
    testState.preview = createPreview(
      'pending-card-context',
      'uninstall',
    );
    rendered.rerender(<WorkshopPreviewPanel />);
    expect(screen.getByRole('button', { name: '收起预览' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('runs dependency repair from the dock header without duplicating the action', async () => {
    testState.preview = createPreview('resolution-incomplete');
    renderWithNotices(<WorkshopPreviewPanel />);
    await screen.findByRole('region', { name: '预览' });

    fireEvent.click(screen.getByRole('button', { name: '自动处理' }));

    expect(testState.preview.actions.repair).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('已自动调整。')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '展开预览' }));
    await screen.findByRole('region', { name: '共享依赖图' });
    expect(screen.getAllByRole('button', { name: '自动处理' })).toHaveLength(1);
  });

  it('hides the repair action when the verdict is already determined', async () => {
    const preview = createPreview();
    testState.preview = {
      ...preview,
      state: {
        ...preview.state,
        projection: invalidVerdictProjection(),
      },
    };
    renderWithNotices(<WorkshopPreviewPanel />);
    await screen.findByRole('region', { name: '预览' });

    expect(screen.queryByRole('button', { name: '自动处理' }))
      .not.toBeInTheDocument();
  });

  it('reports when repair could not change anything', async () => {
    const preview = createPreview('resolution-incomplete');
    testState.preview = {
      ...preview,
      actions: {
        ...preview.actions,
        repair: vi.fn(async () => 'unchanged' as const),
      },
    };
    renderWithNotices(<WorkshopPreviewPanel />);
    await screen.findByRole('region', { name: '预览' });
    const expand = screen.queryByRole('button', { name: '展开预览' });
    if (expand) fireEvent.click(expand);

    fireEvent.click(await screen.findByRole('button', {
      name: '自动处理',
    }));

    expect(await screen.findByText('已尝试自动处理，未发现可调整的内容。'))
      .toBeInTheDocument();
  });

  it('preserves expanded state across consumer client navigations', async () => {
    const rendered = renderWithNotices(<WorkshopPreviewPanel />);
    await screen.findByRole('region', { name: '预览' });
    fireEvent.click(screen.getByRole('button', { name: '展开预览' }));

    testState.pathname = '/workshop/packages/dlc%3Adaoyuan.winter';
    rendered.rerender(<WorkshopPreviewPanel />);
    testState.pathname = '/workshop/publishers/pub_v1_example';
    rendered.rerender(<WorkshopPreviewPanel />);

    expect(screen.getByRole('button', { name: '收起预览' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('hides the duplicate dock on the full configuration route', () => {
    testState.pathname = '/workshop/configurations';
    renderWithNotices(<WorkshopPreviewPanel />);

    expect(screen.queryByRole('region', { name: '预览' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: '共享依赖图' })).not.toBeInTheDocument();
    expect(testState.graphProjections).toEqual([]);
  });

  it('starts an independent preview on its first expansion', async () => {
    testState.embedMode = 'independent';
    const preview = createPreview();
    testState.preview = {
      ...preview,
      state: {
        ...preview.state,
        analysis: { status: 'no-verdict', verdict: null, reason: 'initializing' },
      },
    };
    renderWithNotices(<WorkshopPreviewPanel />);
    await screen.findByRole('region', { name: '预览' });
    expect(preview.actions.start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '展开预览' }));
    expect(preview.actions.start).toHaveBeenCalledOnce();
  });

  it.each(['preparing', 'prepared'] as const)(
    'preserves a %s apply while expanding and collapsing the dock',
    async (status) => {
      const preview = createPreview();
      testState.preview = {
        ...preview,
        tavern: {
          bridge: { status: 'ready', releaseId: 'release-1', generation: 1, dismissible: true },
          snapshotAvailable: true,
          operation: status === 'prepared' ? {
            status,
            preview: { snapshotId: 'snapshot_0123456789', previewId: 'preview_0123456789', planHash: 'a'.repeat(64) },
          } : { status },
        },
        state: {
          ...preview.state,
          projection: {
            ...preview.state.projection,
            capabilities: { repair: false, tavernApply: { mode: 'source-target' } },
          },
        },
      };
      renderWithNotices(<WorkshopPreviewPanel />);
      await screen.findByRole('region', { name: '预览' });
      fireEvent.click(screen.getByRole('button', { name: '展开预览' }));
      fireEvent.click(screen.getByRole('button', { name: '收起预览' }));

      expect(screen.getByRole('button', {
        name: status === 'prepared' ? '确认应用到 SillyTavern' : '验证中',
      })).toBeInTheDocument();
      expect(preview.actions.start).not.toHaveBeenCalled();
      expect(preview.actions.cancelTavernPrepared).not.toHaveBeenCalled();
    },
  );

  it('starts a fresh embedded preview before capturing the current Tavern character', async () => {
    const preview = createPreview();
    testState.preview = {
      ...preview,
      tavern: {
        ...preview.tavern,
        bridge: { status: 'ready', releaseId: 'release-1', generation: 1, dismissible: true },
      },
      state: {
        ...preview.state,
        analysis: { status: 'no-verdict', verdict: null, reason: 'initializing' },
      },
    };
    const view = renderWithNotices(<WorkshopPreviewPanel />);
    await screen.findByRole('region', { name: '预览' });
    expect(preview.actions.start).toHaveBeenCalledOnce();
    expect(preview.actions.captureTavernSnapshot).not.toHaveBeenCalled();

    testState.preview = {
      ...testState.preview,
      state: { ...testState.preview.state, analysis: preview.state.analysis },
    };
    view.rerender(<WorkshopPreviewPanel />);
    expect(preview.actions.captureTavernSnapshot).toHaveBeenCalledOnce();
    expect(preview.actions.start).toHaveBeenCalledOnce();
  });

  it('keeps standalone previews available without activating Tavern capture', async () => {
    testState.embedMode = 'independent';
    renderWithNotices(<WorkshopPreviewPanel />);
    await screen.findByRole('region', { name: '预览' });

    expect(screen.getByRole('button', { name: '展开预览' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: '应用到 SillyTavern' })).not.toBeInTheDocument();
    expect(testState.preview?.actions.activateTavernBridge).not.toHaveBeenCalled();
    expect(testState.preview?.actions.captureTavernSnapshot).not.toHaveBeenCalled();
  });

  it('shows one dismissible apply failure even when directory preview details are closed', async () => {
    const preview = createPreview();
    testState.preview = {
      ...preview,
      tavern: {
        ...preview.tavern,
        operation: { status: 'failed', action: 'prepare', message: '安装内容暂时无法读取，请重试。' },
      },
    };
    renderWithNotices(<WorkshopPreviewPanel />);
    await screen.findByRole('region', { name: '预览' });

    expect(screen.getByRole('button', { name: '展开预览' }))
      .toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('alert', { name: 'SillyTavern 应用状态' }))
      .toHaveTextContent('安装内容暂时无法读取');
    fireEvent.click(screen.getByRole('button', { name: '展开预览' }));
    await screen.findByRole('region', { name: '共享依赖图' });
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '关闭应用提示' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('applies from the mobile directory without opening a dependency preview', async () => {
    const preview = createPreview();
    testState.preview = {
      ...preview,
      tavern: {
        bridge: { status: 'ready', releaseId: 'release-1', generation: 1, dismissible: true },
        operation: { status: 'idle' },
        snapshotAvailable: true,
      },
      state: {
        ...preview.state,
        projection: {
          ...preview.state.projection,
          capabilities: { repair: false, tavernApply: { mode: 'source-target' } },
        },
      },
    };
    const renderPanel = () => (
      <MobileShell tabs={[]} title="公开目录" scrollToTop linkComponent={TestLink}>
        <WorkshopPreviewPanel />
      </MobileShell>
    );
    const view = renderWithNotices(renderPanel());
    const mobile = within(screen.getByRole('banner'));
    fireEvent.click(await mobile.findByRole('button', { name: '应用到 SillyTavern' }));
    expect(preview.actions.prepareTavernApply).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: '打开依赖预览' })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: '共享依赖图' })).not.toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: '预览' }))
      .getByRole('button', { name: '应用到 SillyTavern' })).toBeEnabled();

    testState.preview = {
      ...testState.preview,
      tavern: {
        ...testState.preview.tavern,
        operation: {
          status: 'prepared',
          preview: { snapshotId: 'snapshot_0123456789', previewId: 'preview_0123456789', planHash: 'a'.repeat(64) },
        },
      },
    };
    view.rerender(renderPanel());
    fireEvent.click(mobile.getByRole('button', { name: '确认应用到 SillyTavern' }));
    expect(preview.actions.applyTavernPrepared).toHaveBeenCalledWith('preview_0123456789');
    expect(preview.actions.start).not.toHaveBeenCalled();
    expect(screen.getAllByRole('status', { name: 'SillyTavern 应用状态' })).toHaveLength(1);
  });
});
