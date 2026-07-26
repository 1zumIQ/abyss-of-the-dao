/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MobileShell,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';
import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';
import { createEmptyLocalPreviewProjectionV1 } from '@/modules/local-preview/ui/view-model';
import { workshopPreviewWorkerViewStateSchemaV4 } from '@/modules/local-preview/worker';

import { WorkshopPreviewPanel } from './WorkshopPreviewPanel';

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

vi.mock('@/modules/local-preview/ui/session', () => ({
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
    projection,
  }: Readonly<{
    active: boolean;
    compact: boolean;
    headerStats: unknown;
    projection: unknown;
  }>) => {
    if (!active) return null;
    testState.graphProjections.push(projection);
    testState.graphHeaderStats.push(headerStats);
    testState.graphCompactValues.push(compact);
    return <section aria-label="共享依赖图" />;
  },
}));

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

function createPreview(
  transition: WorkshopPreviewContextValue['state']['transition'] = 'registry-ready',
  reason: 'pending-card-context' | 'resolution-incomplete' = 'pending-card-context',
): WorkshopPreviewContextValue {
  const projection = createEmptyLocalPreviewProjectionV1(reason);
  return {
    actions: {
      start: vi.fn(async () => true),
      importCardFile: vi.fn(async () => true),
      importTavernSnapshot: vi.fn(async () => true),
      setPackageIntent: vi.fn(async () => true),
      repair: vi.fn(async () => true),
      undo: vi.fn(async () => true),
      hydrateReleaseDocuments: vi.fn(async () => true),
      applyDirectSwitch: vi.fn(async () => true),
      applyPackageContent: vi.fn(async () => true),
      prepareTavernApply: vi.fn(async () => null),
      applyTavernPrepared: vi.fn(async () => true),
      cancelTavernPrepared: vi.fn(async () => undefined),
    },
    consumerRegistry: {
      query: vi.fn(async () => {
        throw new Error('Consumer registry is not used by this panel');
      }),
    },
    releaseContent: {
      open: vi.fn(async () => {
        throw new Error('Release content is not used by this panel');
      }),
      query: vi.fn(async () => {
        throw new Error('Release content is not used by this panel');
      }),
    },
    localDetails: {
      loadNode: vi.fn(async () => {
        throw new Error('No preview node is selected by this panel fixture');
      }),
      loadEntryContent: vi.fn(async () => {
        throw new Error('No preview entry is selected by this panel fixture');
      }),
    },
    error: null,
    revision: 1,
    registrySnapshotSource: 'current',
    state: workshopPreviewWorkerViewStateSchemaV4.parse({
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
      installedReleases: [],
      packageIntents: [],
      locks: 0,
      exclusions: 0,
      undoDepth: 0,
      closure: null,
      transition,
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
  });

  it('shares the Worker projection and does not invent a solver conclusion', () => {
    render(<WorkshopPreviewPanel />);

    expect(screen.getByRole('region', { name: '预览' })).toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: '展开预览' });
    const controlledContent = document.getElementById(
      toggle.getAttribute('aria-controls') ?? '',
    );
    expect(controlledContent).toBeInTheDocument();
    expect(controlledContent).toHaveAttribute('hidden');
    expect(screen.queryByRole('region', { name: '共享依赖图' })).not.toBeInTheDocument();
    fireEvent.click(toggle);

    expect(controlledContent).not.toHaveAttribute('hidden');
    expect(screen.getByRole('region', { name: '共享依赖图' })).toBeInTheDocument();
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
    expect(screen.getAllByText('等待角色卡').length).toBeGreaterThan(0);
    expect(document.body).not.toHaveTextContent(/检查通过|无冲突/u);
  });

  it('automatically expands after a successful package intent transition', async () => {
    const rendered = render(<WorkshopPreviewPanel />);
    expect(screen.getByRole('button', { name: '展开预览' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    testState.preview = createPreview('intent-updated');
    rendered.rerender(<WorkshopPreviewPanel />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '收起预览' })).toHaveAttribute(
        'aria-expanded',
        'true',
      );
    });
  });

  it('runs dependency repair from the shared problem summary', () => {
    testState.preview = createPreview('intent-updated', 'resolution-incomplete');
    render(<WorkshopPreviewPanel />);
    const expand = screen.queryByRole('button', { name: '展开预览' });
    if (expand) fireEvent.click(expand);

    fireEvent.click(screen.getByRole('button', { name: '尝试自动处理' }));

    expect(testState.preview.actions.repair).toHaveBeenCalledTimes(1);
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

  it('opens the shared dependency preview from the leading mobile topbar action', () => {
    render(
      <MobileShell tabs={[]} title="公开目录" linkComponent={TestLink}>
        <WorkshopPreviewPanel />
      </MobileShell>,
    );

    const topbar = document.querySelector('.c-mobile-topbar');
    expect(topbar).not.toBeNull();
    const trigger = screen.getByRole('button', { name: '打开依赖预览' });
    expect(trigger).toHaveClass('c-mobile-topbar__action');

    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAccessibleName('依赖预览');
    expect(screen.getByRole('region', { name: '共享依赖图' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '查看完整预览' }))
      .toHaveAttribute('href', '/workshop/configurations');
  });
});
