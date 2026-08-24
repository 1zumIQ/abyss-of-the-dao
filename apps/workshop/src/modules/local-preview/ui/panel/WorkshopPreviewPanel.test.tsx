/** @vitest-environment jsdom */

import {
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MobileShell,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';
import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';
import {
  createEmptyLocalPreviewProjectionV3,
  type LocalPreviewProjectionV3,
} from '@/modules/local-preview/ui/view-model';
import { workshopPreviewWorkerCurrentViewStateSchema } from '@/modules/local-preview/worker';

import { WorkshopPreviewPanel } from './WorkshopPreviewPanel';
import { workshopPreviewHeaderStats } from './presentation';

const testState = vi.hoisted(() => ({
  pathname: '/workshop',
  preview: null as WorkshopPreviewContextValue | null,
  graphProjections: [] as unknown[],
  graphHeaderStats: [] as unknown[],
  graphCompactValues: [] as boolean[],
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
function invalidVerdictProjection(): LocalPreviewProjectionV3 {
  const base = createEmptyLocalPreviewProjectionV3('resolution-incomplete');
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
  } as LocalPreviewProjectionV3;
}

function createPreview(
  transition: WorkshopPreviewContextValue['state']['transition'] = 'registry-ready',
  reason: 'pending-card-context' | 'resolution-incomplete' = 'pending-card-context',
  packageIntentDirection: WorkshopPreviewContextValue['state']['packageIntentDirection'] = null,
): WorkshopPreviewContextValue {
  const projection = {
    ...createEmptyLocalPreviewProjectionV3(reason),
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
        coverage: 'partial',
        coreVersion: '5.2.0',
        managedEntries: {
          exact: 1,
          modified: 0,
          unverified: 0,
          ambiguous: 0,
          unmatched: 0,
        },
        diagnostics: [],
      },
      undoDepth: 0,
      closure: null,
      transition,
      packageIntentDirection,
      projection,
    }),
  };
}

describe('WorkshopPreviewPanel', () => {
  beforeEach(() => {
    testState.pathname = '/workshop';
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
    render(<WorkshopPreviewPanel />);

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

    expect(testState.preview?.actions.start).toHaveBeenCalledTimes(1);
    expect(controlledContent).not.toHaveAttribute('hidden');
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

  it('expands only when a package intent broadcast installs something', async () => {
    const rendered = render(<WorkshopPreviewPanel />);
    expect(screen.getByRole('button', { name: '展开预览' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    // Idempotent intent broadcasts carry no direction and change nothing.
    testState.preview = createPreview('intent-updated');
    rendered.rerender(<WorkshopPreviewPanel />);
    expect(screen.getByRole('button', { name: '展开预览' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    // Uninstall-direction broadcasts (卸载/取消安装) never force the panel open.
    testState.preview = createPreview(
      'intent-updated',
      'pending-card-context',
      'uninstall',
    );
    rendered.rerender(<WorkshopPreviewPanel />);
    expect(screen.getByRole('button', { name: '展开预览' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    testState.preview = createPreview(
      'intent-updated',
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
      'intent-updated',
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
    testState.preview = createPreview('intent-updated', 'resolution-incomplete');
    render(<WorkshopPreviewPanel />);

    fireEvent.click(screen.getByRole('button', { name: '自动处理' }));

    expect(testState.preview.actions.repair).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('已自动调整。')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '展开预览' }));
    await screen.findByRole('region', { name: '共享依赖图' });
    expect(screen.getAllByRole('button', { name: '自动处理' })).toHaveLength(1);
  });

  it('hides the repair action when the verdict is already determined', () => {
    const preview = createPreview();
    testState.preview = {
      ...preview,
      state: {
        ...preview.state,
        projection: invalidVerdictProjection(),
      },
    };
    render(<WorkshopPreviewPanel />);

    expect(screen.queryByRole('button', { name: '自动处理' }))
      .not.toBeInTheDocument();
  });

  it('reports when repair could not change anything', async () => {
    const preview = createPreview('intent-updated', 'resolution-incomplete');
    testState.preview = {
      ...preview,
      actions: {
        ...preview.actions,
        repair: vi.fn(async () => 'unchanged' as const),
      },
    };
    render(<WorkshopPreviewPanel />);
    const expand = screen.queryByRole('button', { name: '展开预览' });
    if (expand) fireEvent.click(expand);

    fireEvent.click(await screen.findByRole('button', {
      name: '自动处理',
    }));

    expect(await screen.findByText('已尝试自动处理，未发现可调整的内容。'))
      .toBeInTheDocument();
  });

  it('preserves expanded state across consumer client navigations', () => {
    const rendered = render(<WorkshopPreviewPanel />);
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
    render(<WorkshopPreviewPanel />);

    expect(screen.queryByRole('region', { name: '预览' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: '共享依赖图' })).not.toBeInTheDocument();
    expect(testState.graphProjections).toEqual([]);
  });

  it('opens the shared dependency preview from the leading mobile topbar action', async () => {
    const user = userEvent.setup();
    window.scrollY = 80;
    testState.preview = createPreview('intent-updated', 'resolution-incomplete');
    render(
      <MobileShell
        tabs={[]}
        title="公开目录"
        scrollToTop
        linkComponent={TestLink}
      >
        <WorkshopPreviewPanel />
      </MobileShell>,
    );

    await screen.findByRole('button', { name: '返回顶部' });

    const trigger = screen.getByRole('button', { name: '打开依赖预览' });

    fireEvent.click(trigger);

    expect(testState.preview?.actions.start).toHaveBeenCalledTimes(1);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAccessibleName('依赖预览');
    expect(await screen.findByRole('region', { name: '共享依赖图' }))
      .toBeInTheDocument();
    expect(await screen.findByRole('link', { name: '查看完整预览' }))
      .toHaveAttribute('href', '/workshop/configurations');
    expect(screen.getByRole('button', { name: '自动处理' }))
      .toBeInTheDocument();

    const nodeSelector = screen.getByRole('button', { name: '选择预览节点' });
    await user.click(nodeSelector);
    nodeSelector.focus();
    await user.tab();
    expect(screen.getByRole('button', { name: '自动处理' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: '节点详情操作' })).toHaveFocus();
  });
});
