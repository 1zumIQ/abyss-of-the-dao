import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/catalog/embed/protocol/workshop-dymod/media-types';
import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';

/** @vitest-environment jsdom */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  encodeRegistryCanonicalJson,
  registryIndexWireSchemaV1,
  verifyRegistryIndexCanonicalBytes,
} from '@/modules/registry/domain';
import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';
import {
  createEmptyLocalPreviewProjectionV1,
  createLocalPreviewProjectionV1,
} from '@/modules/local-preview/ui/view-model';
import {
  workshopPreviewWorkerCurrentViewStateSchema,
  type WorkshopPreviewWorkerViewState,
} from '@/modules/local-preview/worker';

import {
  WorkshopBrowserAuthProvider,
  WorkshopMobileShell,
} from '@/modules/shell/ui';

import { LocalPreviewWorkspaceView } from './LocalPreviewWorkspace';

import { WorkshopNoticeRegion } from '@/modules/shell/ui/WorkshopNotice';

const renderWithNotices = (ui: Parameters<typeof render>[0]) => render(ui, { wrapper: WorkshopNoticeRegion });

const selectedPackageId = 'dlc:daoyuan.winter';
const selectedVersion = '2.0.0';

const INITIAL_STATE = workshopPreviewWorkerCurrentViewStateSchema.parse({
  analysis: {
    status: 'no-verdict',
    verdict: null,
    reason: 'pending-card-context',
  },
  readOnly: false,
  card: null,
  undoDepth: 0,
  closure: null,
  transition: 'registry-ready',
  packageIntentDirection: null,
  projection: createEmptyLocalPreviewProjectionV1(),
});

async function createCardState(): Promise<WorkshopPreviewWorkerViewState> {
  const index = registryIndexWireSchemaV1.parse({
    schemaVersion: 1,
    cardManifests: [],
    packages: [{
      packageId: selectedPackageId,
      type: 'dlc',
      availability: 'available',
      publisher: null,
      releases: [{
        version: selectedVersion,
        availability: 'available',
        displayName: '冬日扩展',
        summary: '冬日扩展测试版本',
        tags: ['story'],
        publishedAt: '2026-07-20T00:00:00.000Z',
        counts: {
          dependencies: 1,
          conflicts: 0,
          worldbookEntries: 1,
          characterEntries: 0,
          regexEntries: 0,
          styles: 0,
          assets: 0,
        },
        artifact: {
          sha256: 'a'.repeat(64),
          byteLength: 2_048,
          mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
        },
        dependencies: { 'daoyuan.core': '^5.2.0' },
        conflicts: {},
        thumbnail: null,
        releaseDocument: {
          pathname: 'packages/01890d57-02d8-7cc1-98a1-123456789ab1'
            + `/releases/${selectedVersion}/release-document.json`,
          sha256: 'b'.repeat(64),
          byteLength: 1_024,
          mediaType: 'application/json',
        },
      }],
    }],
  });
  const encoded = encodeRegistryCanonicalJson(registryIndexWireSchemaV1, index);
  const pinnedIndex = await verifyRegistryIndexCanonicalBytes(encoded.bytes);
  const projection = createLocalPreviewProjectionV1({
    registryIndex: pinnedIndex,
    actual: null,
    closure: null,
    packageContent: new Map(),
    packageIntents: new Map([[selectedPackageId, {
      operation: 'pin',
      version: selectedVersion,
    }]]),
    sessionRevision: 3,
    checking: false,
    readOnly: false,
    tavernInstallationPackageIds: null,
    tavernSourcePlanReady: false,
    missingActualReason: 'pending-card-context',
  });
  return workshopPreviewWorkerCurrentViewStateSchema.parse({
    analysis: {
      status: 'no-verdict',
      verdict: null,
      reason: 'resolution-incomplete',
    },
    readOnly: false,
    card: {
      status: 'exact',
      coverage: 'partial',
      coreVersion: '5.2.0',
      managedEntries: {
        exact: 7,
        modified: 2,
        unverified: 0,
        ambiguous: 1,
        unmatched: 0,
      },
      diagnostics: [],
    },
    undoDepth: 1,
    closure: null,
    transition: 'intent-updated',
    packageIntentDirection: null,
    projection,
  });
}

let cardState: WorkshopPreviewWorkerViewState;

function createPreview(
  state = INITIAL_STATE,
  source: 'current' | 'last-known-good' = 'current',
) {
  const actions = {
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
  };
  return {
    actions,
    value: {
      actions,
      localDetails: {
        loadNode: vi.fn(async () => {
          throw new Error('No preview node is selected by this fixture');
        }),
        loadEntryContent: vi.fn(async () => {
          throw new Error('No preview entry is selected by this fixture');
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
        source,
        error: null,
      },
      state,
    } satisfies WorkshopPreviewContextValue,
  };
}

describe('LocalPreviewWorkspace', () => {
  beforeAll(async () => {
    vi.stubGlobal('ResizeObserver', class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    });
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)));
    cardState = await createCardState();
  });

  afterAll(() => vi.unstubAllGlobals());

  beforeEach(() => vi.clearAllMocks());

  it('starts as an anonymous in-memory file shell without saved configuration UI', async () => {
    const preview = createPreview();
    const rendered = renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);

    await waitFor(() => {
      expect(preview.actions.start).toHaveBeenCalledTimes(1);
    });
    rendered.rerender(<LocalPreviewWorkspaceView preview={preview.value} />);
    expect(preview.actions.start).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('选择 JSON 文件')).toBeEnabled();
    expect(screen.queryByText('选择角色卡，查看已安装内容和可以进行的调整。'))
      .not.toBeInTheDocument();
    expect(screen.queryByText('SillyTavern 角色卡 JSON，最大 16 MiB'))
      .not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '查看配置说明' }));
    expect(await screen.findByText('选择角色卡，查看已安装内容和可以进行的调整。'))
      .toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '查看配置说明' }));
    fireEvent.click(screen.getByRole('button', { name: '查看JSON 文件说明' }));
    expect(await screen.findByText('SillyTavern 角色卡 JSON，最大 16 MiB'))
      .toBeInTheDocument();
    expect(screen.queryByText('正文不发送网络请求')).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: /有效依赖/u }))
      .toBeInTheDocument();
    // 诊断卡与调整内容收进底部抽屉,打开后展示空态。
    fireEvent.click(screen.getByRole('button', { name: '打开检查与调整' }));
    expect(await screen.findByRole('heading', { name: '还没有调整' }))
      .toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/Discord|配额|保存配置|创建配置/u);
  });

  it('uses one accessible page heading without nesting another main landmark', () => {
    const preview = createPreview();
    const rendered = renderWithNotices(
      <main>
        <LocalPreviewWorkspaceView preview={preview.value} />
      </main>,
    );

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: '配置' }))
      .toBeInTheDocument();
    expect(screen.getByRole('region', { name: '配置' }))
      .toBeInTheDocument();
    expect(rendered.container.querySelectorAll('main')).toHaveLength(1);
  });

  it('keeps Registry and action failure details available from the stable warning', async () => {
    const preview = createPreview();
    const degradedPreview = {
      ...preview.value,
      registry: {
        status: 'unavailable' as const,
        source: null,
        error: {
          code: 'registry-unavailable' as const,
          category: 'registry' as const,
          message: '公开目录内容校验未通过。',
          retryable: true,
          stage: 'registry-load' as const,
        },
      },
      actionError: {
        code: 'check-engine-failed' as const,
        category: 'resolver' as const,
        message: '自动检查引擎运行异常。',
        retryable: true,
        stage: 'worker-runtime' as const,
      },
    } satisfies WorkshopPreviewContextValue;

    renderWithNotices(<LocalPreviewWorkspaceView preview={degradedPreview} />);

    expect(screen.getByRole('alert', { name: '预览状态' })).toHaveTextContent('目录暂不可用');
    const details = screen.getByRole('alert', { name: '预览状态' });
    expect(details).toHaveTextContent('公开目录内容校验未通过。');
    expect(details).toHaveTextContent('自动检查引擎运行异常。');
  });

  it('passes the selected File directly to the shared local session', async () => {
    const preview = createPreview();
    renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);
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

  it('clears visible file state on bfcache pagehide and fences a pending import', async () => {
    const preview = createPreview();
    let finishPendingImport!: (imported: boolean) => void;
    preview.actions.importCardFile
      .mockResolvedValueOnce(true)
      .mockImplementationOnce(() => new Promise<boolean>((resolve) => {
        finishPendingImport = resolve;
      }));
    renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);
    const input = screen.getByLabelText('选择 JSON 文件') as HTMLInputElement;
    const selectFile = (file: File) => {
      Object.defineProperty(input, 'files', {
        configurable: true,
        value: { 0: file, length: 1, item: () => file },
      });
      fireEvent.change(input);
    };

    selectFile(new File(['{}'], '桃幽.json', { type: 'application/json' }));
    expect(await screen.findByText('已读取：桃幽.json')).toBeInTheDocument();

    selectFile(new File(['{}'], '晚雪.json', { type: 'application/json' }));
    expect(await screen.findByLabelText('正在本地读取')).toBeDisabled();

    const pageHide = new Event('pagehide');
    Object.defineProperty(pageHide, 'persisted', { value: true });
    fireEvent(window, pageHide);

    expect(screen.getByText('尚未选择文件')).toBeInTheDocument();
    expect(screen.queryByText('已读取：桃幽.json')).not.toBeInTheDocument();
    expect(input).toHaveValue('');

    await act(async () => {
      finishPendingImport(true);
      await Promise.resolve();
    });
    expect(screen.queryByText('已读取：晚雪.json')).not.toBeInTheDocument();
    expect(screen.getByText('尚未选择文件')).toBeInTheDocument();
  });

  it('renders only the bounded Worker graph and diff without inventing a verdict', async () => {
    const preview = createPreview(cardState);
    renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);

    // 画布布局(ELK)是异步的,先等画布出现再断言节点内容;门禁并发负载下
    // 放宽等待超时。
    await screen.findByRole('application', {
      name: '本地配置内容与依赖关系',
    }, { timeout: 15_000 });
    expect(screen.getByText('已读取')).toBeInTheDocument();
    expect(screen.getAllByText('冬日扩展').length).toBeGreaterThan(0);
    expect(screen.queryByText('依赖关系详情尚未准备完成')).not.toBeInTheDocument();
    expect(screen.queryByText('检查通过')).not.toBeInTheDocument();

    // 诊断卡与 diff 收进底部抽屉,打开后可见。
    fireEvent.click(screen.getByRole('button', { name: /打开检查与调整/ }));
    expect(await screen.findByText('准备安装 v2.0.0')).toBeInTheDocument();
    expect(screen.getAllByText('尚未完成').length).toBeGreaterThan(0);
    expect(screen.queryByText('还没有调整')).not.toBeInTheDocument();
    await flushPendingUpdates();
  });

  it('undoes through the shared session without duplicating Registry notices', () => {
    const preview = createPreview(cardState, 'last-known-good');
    renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);

    expect(screen.queryByText(/暂时无法检查更新/u)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /撤销调整/ }));
    expect(preview.actions.undo).toHaveBeenCalledTimes(1);
  });

  it('disables file replacement and undo when the session becomes read-only', () => {
    const preview = createPreview(workshopPreviewWorkerCurrentViewStateSchema.parse({
      ...cardState,
      analysis: {
        status: 'no-verdict',
        verdict: null,
        reason: 'snapshot-expired',
      },
      readOnly: true,
    }));
    renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);

    expect(screen.getByLabelText('刷新后重新选择')).toBeDisabled();
    expect(screen.getByRole('button', { name: /撤销调整/ })).toBeDisabled();
  });

  it('hides manual JSON import inside a Tavern iframe so the bridge path stays the single source of truth', () => {
    // Pretend this Workshop surface lives inside a parent Tavern iframe.
    // The tavern-bridge client still can't talk to anyone in unit tests, but
    // the embed-mode switch flips the consumer UI to the Tavern bridge picker
    // and refuses to render the manual JSON file picker at the same time.
    const originalParent = Object.getOwnPropertyDescriptor(window, 'parent');
    Object.defineProperty(window, 'parent', {
      configurable: true,
      value: { postMessage: vi.fn() },
    });
    try {
      const preview = createPreview();
      renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);

      expect(screen.queryByLabelText('选择 JSON 文件')).not.toBeInTheDocument();
      expect(screen.queryByText('尚未选择文件')).not.toBeInTheDocument();
      expect(screen.queryByText('SillyTavern 角色卡 JSON，最大 16 MiB'))
        .not.toBeInTheDocument();
    } finally {
      if (originalParent) {
        Object.defineProperty(window, 'parent', originalParent);
      } else {
        Reflect.deleteProperty(window, 'parent');
      }
    }
  });

  it('uses the shared dismissible Tavern feedback without a duplicate page notice', () => {
    const originalParent = Object.getOwnPropertyDescriptor(window, 'parent');
    Object.defineProperty(window, 'parent', {
      configurable: true,
      value: { postMessage: vi.fn() },
    });
    try {
      const preview = createPreview();
      renderWithNotices(<LocalPreviewWorkspaceView preview={{
        ...preview.value,
        tavern: {
          ...preview.value.tavern,
          operation: { status: 'failed', action: 'prepare', message: '安装内容暂时无法读取，请重试。' },
        },
      }} />);

      expect(screen.getByRole('alert', { name: 'SillyTavern 应用状态' }))
        .toHaveTextContent('安装内容暂时无法读取');
      expect(screen.getAllByRole('alert')).toHaveLength(1);
      fireEvent.click(screen.getByRole('button', { name: '关闭应用提示' }));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally {
      if (originalParent) {
        Object.defineProperty(window, 'parent', originalParent);
      } else {
        Reflect.deleteProperty(window, 'parent');
      }
    }
  });

  it('time-shares the setup bar with the auto-resolve feedback', async () => {
    const preview = createPreview({
      ...cardState,
      projection: {
        ...cardState.projection,
        capabilities: { repair: true, tavernApply: null },
        graph: {
          ...cardState.projection.graph,
          verdict: {
            status: 'no-verdict' as const,
            verdict: null,
            reason: 'resolution-incomplete' as const,
            diagnosticCodes: [],
          },
        },
      },
    });
    renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);

    // 平时 setupBar 显示 picker 的 detail 行。
    expect(screen.getByText('更换文件后，当前调整会重置。')).toBeInTheDocument();

    fireEvent.click(await screen.findByRole('button', {
      name: '自动处理',
    }));

    // 反馈短暂替换 detail 行而不是叠加,布局高度不受影响。
    expect(await screen.findByText('已自动调整。')).toBeInTheDocument();
    expect(screen.queryByText('更换文件后，当前调整会重置。'))
      .not.toBeInTheDocument();
  });

  it('shows and clears auto-resolve feedback when Tavern has no idle detail', async () => {
    const originalParent = Object.getOwnPropertyDescriptor(window, 'parent');
    Object.defineProperty(window, 'parent', {
      configurable: true,
      value: { postMessage: vi.fn() },
    });
    try {
      const preview = createPreview({
        ...INITIAL_STATE,
        projection: {
          ...INITIAL_STATE.projection,
          capabilities: { repair: true, tavernApply: null },
        },
      });
      renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);

      // 此用例只验证反馈计时；等待懒加载图面完成后再启用假定时器，避免
      // 将无关的动态导入更新遗留到 act 之外。
      await screen.findByRole(
        'heading',
        { level: 2, name: '依赖关系' },
        { timeout: 15_000 },
      );
      vi.useFakeTimers();

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: '自动处理' }));
      });
      expect(screen.getByText('已自动调整。')).toHaveAttribute('role', 'status');

      act(() => vi.advanceTimersByTime(5_000));
      expect(screen.queryByText('已自动调整。')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
      if (originalParent) {
        Object.defineProperty(window, 'parent', originalParent);
      } else {
        Reflect.deleteProperty(window, 'parent');
      }
    }
  });


  it('renders the mobile file action in MobileShell and delegates click to the file input', async () => {
    const preview = createPreview();
    const rendered = renderWithNotices(
      <WorkshopBrowserAuthProvider>
        <WorkshopMobileShell>
          <LocalPreviewWorkspaceView preview={preview.value} />
        </WorkshopMobileShell>
      </WorkshopBrowserAuthProvider>,
    );

    await screen.findByRole(
      'heading',
      { level: 2, name: '依赖关系' },
      { timeout: 15_000 },
    );

    const mobileButton = screen.getByRole('button', { name: '选择 JSON 文件' });
    expect(mobileButton).toBeEnabled();

    const input = rendered.container.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input).not.toBeNull();
    const inputClickSpy = vi.spyOn(input, 'click');

    fireEvent.click(mobileButton);
    expect(inputClickSpy).toHaveBeenCalledTimes(1);
  });

  it('updates the mobile action button label and disabled state with session transitions', () => {
    const preview = createPreview(workshopPreviewWorkerCurrentViewStateSchema.parse({
      ...cardState,
      readOnly: true,
    }));
    renderWithNotices(
      <WorkshopBrowserAuthProvider>
        <WorkshopMobileShell>
          <LocalPreviewWorkspaceView preview={preview.value} />
        </WorkshopMobileShell>
      </WorkshopBrowserAuthProvider>,
    );

    const mobileButton = screen.getByRole('button', { name: '刷新后重新选择' });
    expect(mobileButton).toBeDisabled();
  });
});
