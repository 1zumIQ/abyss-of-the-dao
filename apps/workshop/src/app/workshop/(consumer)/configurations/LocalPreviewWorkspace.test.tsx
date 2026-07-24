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
  deepFreezeLocalPreviewValue,
  type VerifiedPinnedRegistryIndexV1,
} from '@/modules/local-preview/domain';
import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';
import {
  createEmptyLocalPreviewProjectionV1,
  createLocalPreviewProjectionV1,
} from '@/modules/local-preview/ui/view-model';
import { workshopPreviewWorkerViewStateSchemaV4 } from '@/modules/local-preview/worker';

import { LocalPreviewWorkspaceView } from './LocalPreviewWorkspace';

const selectedPackageId = 'dlc:daoyuan.winter';
const selectedVersion = '2.0.0';

const CARD_INDEX = deepFreezeLocalPreviewValue({
  sourceSchemaVersion: 2,
  identity: {
    bytes: new Uint8Array([0x7b]),
    byteLength: 1,
    sha256: '1'.repeat(64),
    canonicalJson: '{}',
  },
  current: deepFreezeLocalPreviewValue({
      schemaVersion: 2,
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
          artifact: { sha256: 'a'.repeat(64) },
          dependencies: {},
          conflicts: {},
        }],
      }],
  }),
}) as unknown as VerifiedPinnedRegistryIndexV1;

const CARD_PROJECTION = createLocalPreviewProjectionV1({
  registryIndex: CARD_INDEX,
  actual: null,
  closure: null,
  packageIntents: new Map([[selectedPackageId, {
    operation: 'pin',
    version: selectedVersion,
  }]]),
  sessionRevision: 3,
  checking: false,
  readOnly: false,
  missingActualReason: 'pending-card-context',
});

const INITIAL_STATE = workshopPreviewWorkerViewStateSchemaV4.parse({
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
  projection: createEmptyLocalPreviewProjectionV1(),
});

const CARD_STATE = workshopPreviewWorkerViewStateSchemaV4.parse({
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
  installedReleases: [{
    packageId: 'mod:pub_v1_example.snow',
    version: '1.2.3',
    status: 'available',
    diagnostics: [],
  }],
  packageIntents: [{
    packageId: selectedPackageId,
    operation: 'pin',
    version: selectedVersion,
  }],
  locks: 1,
  exclusions: 0,
  undoDepth: 1,
  closure: null,
  transition: 'intent-updated',
  projection: CARD_PROJECTION,
});

function createPreview(
  state = INITIAL_STATE,
  source: WorkshopPreviewContextValue['registrySnapshotSource'] = 'current',
) {
  const actions = {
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
  };
  return {
    actions,
    value: {
      actions,
      consumerRegistry: {
        query: vi.fn(async () => {
          throw new Error('Consumer registry is not used by this view');
        }),
      },
      releaseContent: {
        open: vi.fn(async () => {
          throw new Error('Release content is not used by this view');
        }),
        query: vi.fn(async () => {
          throw new Error('Release content is not used by this view');
        }),
      },
      localDetails: {
        loadNode: vi.fn(async () => {
          throw new Error('No preview node is selected by this fixture');
        }),
        loadEntryContent: vi.fn(async () => {
          throw new Error('No preview entry is selected by this fixture');
        }),
      },
      error: null,
      revision: 1,
      registrySnapshotSource: source,
      state,
    } satisfies WorkshopPreviewContextValue,
  };
}

describe('LocalPreviewWorkspace', () => {
  beforeAll(() => {
    vi.stubGlobal('ResizeObserver', class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    });
  });

  afterAll(() => vi.unstubAllGlobals());

  beforeEach(() => vi.clearAllMocks());

  it('starts as an anonymous in-memory file shell without saved configuration UI', async () => {
    const preview = createPreview();
    render(<LocalPreviewWorkspaceView preview={preview.value} />);

    expect(screen.getByLabelText('选择 JSON 文件')).toBeEnabled();
    expect(screen.getByText('SillyTavern 角色卡 JSON，最大 16 MiB'))
      .toBeInTheDocument();
    expect(screen.queryByText('正文不发送网络请求')).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: '暂无内容' }))
      .toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '还没有调整' }))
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

  it('clears visible file state on bfcache pagehide and fences a pending import', async () => {
    const preview = createPreview();
    let finishPendingImport!: (imported: boolean) => void;
    preview.actions.importCardFile
      .mockResolvedValueOnce(true)
      .mockImplementationOnce(() => new Promise<boolean>((resolve) => {
        finishPendingImport = resolve;
      }));
    render(<LocalPreviewWorkspaceView preview={preview.value} />);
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

  it('renders only the bounded Worker graph and diff without inventing a verdict', () => {
    const preview = createPreview(CARD_STATE);
    render(<LocalPreviewWorkspaceView preview={preview.value} />);

    expect(screen.getByText('已读取')).toBeInTheDocument();
    expect(screen.getAllByText('冬日扩展').length).toBeGreaterThan(0);
    expect(screen.getByText('准备加入 v2.0.0')).toBeInTheDocument();
    expect(screen.getByLabelText('本地预览统计'))
      .toHaveTextContent('角色卡已读取核心v5.2.0已安装1调整1锁定1移除0');
    expect(screen.getAllByText('尚未完成').length).toBeGreaterThan(0);
    expect(screen.queryByText('还没有调整')).not.toBeInTheDocument();
    expect(screen.queryByText('依赖关系详情尚未准备完成')).not.toBeInTheDocument();
    expect(screen.queryByText('检查通过')).not.toBeInTheDocument();
  });

  it('undoes through the shared session and warns when using last-known-good content', () => {
    const preview = createPreview(CARD_STATE, 'last-known-good');
    render(<LocalPreviewWorkspaceView preview={preview.value} />);

    expect(screen.getByText('暂时无法检查更新，正在使用上次成功读取的内容。'))
      .toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '撤销调整' }));
    expect(preview.actions.undo).toHaveBeenCalledTimes(1);
  });

  it('disables file replacement and undo when the session becomes read-only', () => {
    const preview = createPreview(workshopPreviewWorkerViewStateSchemaV4.parse({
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
    expect(screen.getByRole('button', { name: '撤销调整' })).toBeDisabled();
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
      render(<LocalPreviewWorkspaceView preview={preview.value} />);

      expect(screen.queryByLabelText('选择 JSON 文件')).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: '选择角色卡' }))
        .not.toBeInTheDocument();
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
});
