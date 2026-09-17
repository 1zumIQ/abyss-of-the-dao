/** @vitest-environment jsdom */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import postcss from 'postcss';
import { describe, expect, it, vi } from 'vitest';

import type {
  LocalPreviewInteractionEntryContentDetailV1,
  LocalPreviewInteractionNodeV1,
} from '@/modules/local-preview/ui/view-model';

import { LocalPreviewNodeInspector } from './LocalPreviewNodeInspector';

const PACKAGE_ID = 'dlc:daoyuan.inspector_test';
const VERSION = '1.2.3';
const ENTRY_ID = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const NAMED_ENTRY_ID = 'daoyuan.character.检查器测试条目';
const ENTRY_TITLE = '检查器测试条目';

function node(): LocalPreviewInteractionNodeV1 {
  return {
    nodeId: `package:${PACKAGE_ID}`,
    kind: 'package',
    ownerId: PACKAGE_ID,
    title: '检查器测试包',
    packageType: 'dlc',
    versions: { installed: VERSION, next: VERSION },
    membership: { installed: true, next: true },
    hardPinned: false,
    hardExcluded: false,
    canPinVersion: true,
    canChangeMembership: true,
    required: false,
    runtimeStatus: { installed: 'enabled', next: 'enabled' },
    editable: true,
    canResetSwitchDefaults: true,
    canRestoreAllOriginal: true,
    contentStatus: 'modified',
    notice: null,
    entries: [{
      entryId: ENTRY_ID,
      title: null,
      kind: 'character',
      enabled: { installed: false, next: false, default: true },
      editable: true,
      canResetSwitchDefault: true,
      content: {
        installedStatus: 'modified',
        nextStatus: 'modified',
        changedFromInstalled: false,
        detailAvailable: true,
        canRestoreOriginal: true,
      },
      accessibleText: '条目当前停用，正文有本地修改',
    }],
  };
}

function ordinaryComponentNode(
  selected = true,
): LocalPreviewInteractionNodeV1 {
  return {
    ...node(),
    nodeId: 'component:daoyuan.inspector_component',
    kind: 'component',
    ownerId: 'daoyuan.inspector_component',
    title: '检查器测试组件',
    packageType: null,
    versions: { installed: VERSION, next: selected ? VERSION : null },
    membership: { installed: true, next: selected },
    canPinVersion: false,
    canChangeMembership: true,
    runtimeStatus: {
      installed: 'disabled',
      next: selected ? 'disabled' : null,
    },
    editable: selected,
  };
}

function detail(): LocalPreviewInteractionEntryContentDetailV1 {
  return {
    schemaVersion: 1,
    packageId: PACKAGE_ID,
    version: VERSION,
    availability: 'available',
    entry: {
      detailId: ENTRY_ID,
      entryId: ENTRY_ID,
      kind: 'character',
      title: ENTRY_TITLE,
      actualContentStatus: 'modified-package-content',
      proposedContentStatus: 'modified-package-content',
      contentChangedFromActual: false,
      actualEnabled: false,
      proposedEnabled: false,
      defaultEnabled: true,
      switchChangedFromActual: false,
      diagnostics: [{
        code: 'PACKAGE_RELEASE_ENTRY_CONTENT_MODIFIED',
        effect: 'warning',
      }],
    },
    fields: [{
      fieldId: 'character.worldbook.content',
      label: '正文',
      actual: {
        status: 'value',
        preview: 'local',
        utf8Bytes: 5,
        truncated: false,
      },
      original: {
        status: 'value',
        preview: 'original',
        utf8Bytes: 8,
        truncated: false,
      },
      proposed: {
        status: 'value',
        preview: 'local',
        utf8Bytes: 5,
        truncated: false,
      },
      actualChangedFromOriginal: true,
      proposedChangedFromOriginal: true,
      proposedChangedFromActual: false,
      truncated: false,
    }],
    truncated: false,
    usage: { fields: 1, previewUtf8Bytes: 18 },
  };
}

describe('LocalPreviewNodeInspector', () => {
  it('renders the automatic orphan notice supplied by the interaction projection', () => {
    const notice = '检查器测试包为自动安装，但是当前没有其它内容依赖 检查器测试包';
    render(
      <LocalPreviewNodeInspector
        applyPackageContentAction={vi.fn(async () => true)}
        applySwitchAction={vi.fn(async () => true)}
        loadEntryContentDetail={vi.fn(async () => detail())}
        node={{ ...node(), notice }}
        setPackageIntent={vi.fn(async () => true)}
      />,
    );

    expect(screen.getByText(notice)).toBeVisible();
  });

  it('closes ordinary component membership independently from runtime status', async () => {
    const applySwitchAction = vi.fn(async () => true);
    const rendered = render(
      <LocalPreviewNodeInspector
        applyPackageContentAction={vi.fn(async () => true)}
        applySwitchAction={applySwitchAction}
        loadEntryContentDetail={vi.fn(async () => detail())}
        node={ordinaryComponentNode()}
        setPackageIntent={vi.fn(async () => true)}
      />,
    );

    expect(screen.queryByRole('switch', { name: '检查器测试组件开关' }))
      .not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '停用 检查器测试组件' }));
    await waitFor(() => expect(applySwitchAction).toHaveBeenCalledWith({
      kind: 'set-owner-activation',
      target: { kind: 'component', id: 'daoyuan.inspector_component' },
      enabled: false,
    }));

    rendered.rerender(
      <LocalPreviewNodeInspector
        applyPackageContentAction={vi.fn(async () => true)}
        applySwitchAction={applySwitchAction}
        loadEntryContentDetail={vi.fn(async () => detail())}
        node={ordinaryComponentNode(false)}
        setPackageIntent={vi.fn(async () => true)}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '激活 检查器测试组件' }));
    await waitFor(() => expect(applySwitchAction).toHaveBeenLastCalledWith({
      kind: 'set-owner-activation',
      target: { kind: 'component', id: 'daoyuan.inspector_component' },
      enabled: true,
    }));
  });

  it('coalesces resize notifications into one cancellable animation frame', () => {
    let observerCallback: ResizeObserverCallback | null = null;
    let observerInstance: ResizeObserver | null = null;
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) {
        observerCallback = callback;
        observerInstance = this as unknown as ResizeObserver;
      }

      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    });
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrameId = 0;
    const requestFrame = vi.spyOn(window, 'requestAnimationFrame')
      .mockImplementation((callback) => {
        const frameId = ++nextFrameId;
        frames.set(frameId, callback);
        return frameId;
      });
    const cancelFrame = vi.spyOn(window, 'cancelAnimationFrame')
      .mockImplementation((frameId) => {
        frames.delete(frameId);
      });

    try {
      const rendered = render(
        <LocalPreviewNodeInspector
          applyPackageContentAction={vi.fn(async () => true)}
          applySwitchAction={vi.fn(async () => true)}
          loadEntryContentDetail={vi.fn(async () => detail())}
          node={node()}
          setPackageIntent={vi.fn(async () => true)}
        />,
      );
      expect(observerCallback).not.toBeNull();

      act(() => {
        observerCallback!([], observerInstance!);
        observerCallback!([], observerInstance!);
      });

      expect(frames.size).toBe(1);

      rendered.unmount();

      expect(frames.size).toBe(0);
    } finally {
      requestFrame.mockRestore();
      cancelFrame.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('keeps switch resets and content restores as separate ID-only actions', async () => {
    const applySwitchAction = vi.fn(async () => true);
    const applyPackageContentAction = vi.fn(async () => true);
    const setPackageIntent = vi.fn(async () => true);
    render(
      <LocalPreviewNodeInspector
        applyPackageContentAction={applyPackageContentAction}
        applySwitchAction={applySwitchAction}
        loadEntryContentDetail={vi.fn(async () => detail())}
        node={node()}
        setPackageIntent={setPackageIntent}
      />,
    );

    fireEvent.click(screen.getByRole('switch', { name: '检查器测试包开关' }));
    await waitFor(() => expect(applySwitchAction).toHaveBeenCalledWith({
      kind: 'set-owner-activation',
      target: { kind: 'package', id: PACKAGE_ID },
      enabled: false,
    }));

    fireEvent.click(screen.getByRole('button', {
      name: '恢复检查器测试包默认开关',
    }));
    await waitFor(() => expect(applySwitchAction).toHaveBeenCalledWith({
      kind: 'reset-node-switch-defaults',
      target: { kind: 'package', id: PACKAGE_ID },
    }));

    fireEvent.click(screen.getByRole('button', { name: '全部还原' }));
    await waitFor(() => expect(applyPackageContentAction).toHaveBeenCalledWith(
      PACKAGE_ID,
      '1.2.3',
      { kind: 'restore-package-original' },
    ));

    fireEvent.click(screen.getByRole('button', { name: '还原原版' }));
    await waitFor(() => expect(applyPackageContentAction).toHaveBeenCalledWith(
      PACKAGE_ID,
      '1.2.3',
      { kind: 'restore-entry-original', entryId: ENTRY_ID },
    ));
    expect(applySwitchAction).not.toHaveBeenCalledWith(expect.objectContaining({
      kind: 'restore-package-original',
    }));

    fireEvent.click(screen.getByRole('button', { name: `固定 v${VERSION}` }));
    await waitFor(() => expect(setPackageIntent).toHaveBeenCalledWith(
      PACKAGE_ID,
      { operation: 'pin', version: VERSION },
    ));

    fireEvent.click(screen.getByRole('button', { name: '移除 检查器测试包' }));
    await waitFor(() => expect(setPackageIntent).toHaveBeenCalledWith(
      PACKAGE_ID,
      { operation: 'remove' },
    ));
  });

  it('loads only the selected entry bounded content detail and collapses on toggle', async () => {
    const loadEntryContentDetail = vi.fn(async () => detail());
    render(
      <LocalPreviewNodeInspector
        applyPackageContentAction={vi.fn(async () => true)}
        applySwitchAction={vi.fn(async () => true)}
        loadEntryContentDetail={loadEntryContentDetail}
        node={node()}
        setPackageIntent={vi.fn(async () => true)}
      />,
    );

    const toggle = screen.getByRole('button', { name: '查看内容变化' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);

    await waitFor(() => expect(loadEntryContentDetail).toHaveBeenCalledWith(
      { packageId: PACKAGE_ID, version: VERSION, entryId: ENTRY_ID },
      { signal: expect.any(AbortSignal) },
    ));
    expect(await screen.findByRole('heading', { name: '正文' })).toBeInTheDocument();
    expect(screen.getByText('local')).toBeInTheDocument();
    expect(screen.getByText('original')).toBeInTheDocument();
    expect(screen.queryByText(/sourceIndex|locator|marker/u)).not.toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('heading', { name: '正文' })).not.toBeInTheDocument();
    expect(loadEntryContentDetail).toHaveBeenCalledTimes(1);
  });

  it('keeps at most one entry content diff expanded', async () => {
    const baseNode = node();
    const twoEntryNode: LocalPreviewInteractionNodeV1 = {
      ...baseNode,
      entries: [
        baseNode.entries[0]!,
        { ...baseNode.entries[0]!, entryId: `${ENTRY_ID}-2` },
      ],
    };
    render(
      <LocalPreviewNodeInspector
        applyPackageContentAction={vi.fn(async () => true)}
        applySwitchAction={vi.fn(async () => true)}
        loadEntryContentDetail={vi.fn(async () => detail())}
        node={twoEntryNode}
        setPackageIntent={vi.fn(async () => true)}
      />,
    );

    const [firstToggle, secondToggle] = screen.getAllByRole('button', {
      name: '查看内容变化',
    });
    fireEvent.click(firstToggle!);
    expect(await screen.findByRole('heading', { name: '正文' })).toBeInTheDocument();

    fireEvent.click(secondToggle!);

    expect(await screen.findAllByRole('heading', { name: '正文' })).toHaveLength(1);
    expect(firstToggle).toHaveAttribute('aria-expanded', 'false');
    expect(secondToggle).toHaveAttribute('aria-expanded', 'true');
  });

  it('asks for a re-open instead of a retry when a content detail fails', async () => {
    let calls = 0;
    const loadEntryContentDetail = vi.fn(async () => {
      calls += 1;
      if (calls === 1) throw new Error('transient');
      return detail();
    });
    render(
      <LocalPreviewNodeInspector
        applyPackageContentAction={vi.fn(async () => true)}
        applySwitchAction={vi.fn(async () => true)}
        loadEntryContentDetail={loadEntryContentDetail}
        node={node()}
        setPackageIntent={vi.fn(async () => true)}
      />,
    );

    const toggle = screen.getByRole('button', { name: '查看内容变化' });
    fireEvent.click(toggle);

    // A failed read may be a deterministic capacity fact, so the panel never
    // offers a retry; it names the recovery that does re-read the entry.
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('请收起后重新打开该条目');
    expect(screen.queryByRole('button', { name: '重试' })).not.toBeInTheDocument();

    fireEvent.click(toggle);
    fireEvent.click(toggle);

    expect(await screen.findByRole('heading', { name: '正文' })).toBeInTheDocument();
    expect(loadEntryContentDetail).toHaveBeenCalledTimes(2);
  });

  it('disables mutations while checking without presenting a verdict', () => {
    render(
      <LocalPreviewNodeInspector
        applyPackageContentAction={vi.fn(async () => true)}
        applySwitchAction={vi.fn(async () => true)}
        checking
        loadEntryContentDetail={vi.fn(async () => detail())}
        node={node()}
        setPackageIntent={vi.fn(async () => true)}
      />,
    );

    expect(screen.getByText('正在更新预览…'))
      .toBeInTheDocument();
    expect(screen.getByRole('button', { name: '全部还原' })).toBeDisabled();
    expect(screen.getByRole('switch', { name: `${ENTRY_ID}开关` })).toBeDisabled();
  });

  it('hides actions that cannot do anything', () => {
    const unavailableNode: LocalPreviewInteractionNodeV1 = {
      ...node(),
      canChangeMembership: false,
      canPinVersion: false,
      canResetSwitchDefaults: false,
      canRestoreAllOriginal: false,
      editable: false,
      entries: node().entries.map((entry) => ({
        ...entry,
        editable: false,
        canResetSwitchDefault: false,
        content: {
          ...entry.content,
          canRestoreOriginal: false,
          detailAvailable: false,
        },
      })),
    };
    render(
      <LocalPreviewNodeInspector
        applyPackageContentAction={vi.fn(async () => true)}
        applySwitchAction={vi.fn(async () => true)}
        loadEntryContentDetail={vi.fn(async () => detail())}
        node={unavailableNode}
        setPackageIntent={vi.fn(async () => true)}
      />,
    );

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getAllByText('已启用')).not.toHaveLength(0);
    expect(screen.queryByText('查看内容变化')).not.toBeInTheDocument();
  });

  it('paginates large entry sets without rendering every control at once', () => {
    const baseNode = node();
    const paginatedNode: LocalPreviewInteractionNodeV1 = {
      ...baseNode,
      entries: Array.from({ length: 7 }, (_, index) => ({
        ...baseNode.entries[0]!,
        entryId: `${ENTRY_ID}-${index + 1}`,
      })),
    };
    render(
      <LocalPreviewNodeInspector
        applyPackageContentAction={vi.fn(async () => true)}
        applySwitchAction={vi.fn(async () => true)}
        loadEntryContentDetail={vi.fn(async () => detail())}
        node={paginatedNode}
        setPackageIntent={vi.fn(async () => true)}
      />,
    );

    expect(screen.getByText(`${ENTRY_ID}-1`)).toBeInTheDocument();
    expect(screen.queryByText(`${ENTRY_ID}-7`)).not.toBeInTheDocument();
    expect(screen.getByLabelText('检查器测试包条目分页'))
      .toHaveTextContent('已显示至 6 / 7');

    fireEvent.click(screen.getByRole('button', { name: '下一页' }));

    expect(screen.queryByText(`${ENTRY_ID}-1`)).not.toBeInTheDocument();
    expect(screen.getByText(`${ENTRY_ID}-7`)).toBeInTheDocument();
    expect(screen.getByLabelText('检查器测试包条目分页'))
      .toHaveTextContent('已显示至 7 / 7');
  });

  it('distinguishes component activation from package installation in header metadata', () => {
    const props = {
      applyPackageContentAction: vi.fn(async () => true),
      applySwitchAction: vi.fn(async () => true),
      loadEntryContentDetail: vi.fn(async () => detail()),
      setPackageIntent: vi.fn(async () => true),
    };
    const { rerender } = render(
      <LocalPreviewNodeInspector
        {...props}
        node={{ ...node(), versions: { installed: VERSION, next: '1.4.0' } }}
      />,
    );

    expect(screen.getByText('v1.2.3')).toBeInTheDocument();

    // 已激活组件同样展示当前版本 badge。
    rerender(
      <LocalPreviewNodeInspector
        {...props}
        node={{
          ...node(),
          kind: 'component',
          nodeId: `component:${PACKAGE_ID}`,
          packageType: null,
          versions: { installed: VERSION, next: VERSION },
        }}
      />,
    );
    expect(screen.getByText('v1.2.3')).toBeInTheDocument();
    expect(screen.queryByText('尚未安装')).not.toBeInTheDocument();

    rerender(
      <LocalPreviewNodeInspector
        {...props}
        node={{ ...node(), versions: { installed: null, next: null } }}
      />,
    );

    expect(screen.getByText('尚未安装')).toBeInTheDocument();
    expect(screen.queryByText('v1.2.3')).not.toBeInTheDocument();

    rerender(
      <LocalPreviewNodeInspector
        {...props}
        node={{
          ...ordinaryComponentNode(),
          versions: { installed: null, next: VERSION },
          membership: { installed: false, next: true },
        }}
      />,
    );

    expect(screen.getByText('尚未激活')).toBeInTheDocument();
    expect(screen.queryByText('尚未安装')).not.toBeInTheDocument();

    rerender(
      <LocalPreviewNodeInspector
        {...props}
        componentRole="role-pool"
        node={{
          ...ordinaryComponentNode(),
          versions: { installed: null, next: VERSION },
          membership: { installed: false, next: true },
        }}
      />,
    );

    expect(screen.getByText('尚未切换')).toBeInTheDocument();
    expect(screen.queryByText('尚未激活')).not.toBeInTheDocument();
  });

  it('shows readable entry titles and collapses unchanged facts into one summary', () => {
    const baseNode = node();
    const unchangedNode: LocalPreviewInteractionNodeV1 = {
      ...baseNode,
      entries: baseNode.entries.map((entry) => ({
        ...entry,
        entryId: NAMED_ENTRY_ID,
        enabled: { installed: true, next: true, default: true },
        content: {
          ...entry.content,
          installedStatus: 'exact',
          nextStatus: 'exact',
          canRestoreOriginal: false,
        },
      })),
    };
    render(
      <LocalPreviewNodeInspector
        applyPackageContentAction={vi.fn(async () => true)}
        applySwitchAction={vi.fn(async () => true)}
        loadEntryContentDetail={vi.fn(async () => detail())}
        node={unchangedNode}
        setPackageIntent={vi.fn(async () => true)}
      />,
    );

    expect(screen.getByRole('heading', { name: ENTRY_TITLE })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: `${ENTRY_TITLE}开关` }))
      .toBeInTheDocument();
    expect(screen.queryByText(NAMED_ENTRY_ID)).not.toBeInTheDocument();
    expect(screen.getByText('与原版一致')).toBeInTheDocument();
    expect(screen.queryByText('已安装')).not.toBeInTheDocument();
    expect(screen.queryByText('原版默认')).not.toBeInTheDocument();
  });

  it('prefers the projected entry title over the id-derived fallback', () => {
    const baseNode = node();
    const titledNode: LocalPreviewInteractionNodeV1 = {
      ...baseNode,
      entries: baseNode.entries.map((entry) => ({
        ...entry,
        title: '贝拉的世界书条目',
      })),
    };
    render(
      <LocalPreviewNodeInspector
        applyPackageContentAction={vi.fn(async () => true)}
        applySwitchAction={vi.fn(async () => true)}
        loadEntryContentDetail={vi.fn(async () => detail())}
        node={titledNode}
        setPackageIntent={vi.fn(async () => true)}
      />,
    );

    expect(screen.getByRole('heading', { name: '贝拉的世界书条目' }))
      .toBeInTheDocument();
    expect(screen.queryByText(ENTRY_ID)).not.toBeInTheDocument();
  });

  it('presents an inactive candidate separately from its reviewed next content', () => {
    const baseNode = node();
    const candidateNode: LocalPreviewInteractionNodeV1 = {
      ...baseNode,
      kind: 'component',
      nodeId: `component:${PACKAGE_ID}`,
      packageType: null,
      versions: { installed: null, next: VERSION },
      membership: { installed: false, next: true },
      runtimeStatus: { installed: null, next: 'disabled' },
      contentStatus: 'not-applicable',
      entries: baseNode.entries.map((entry) => ({
        ...entry,
        content: {
          ...entry.content,
          installedStatus: 'not-applicable',
          nextStatus: 'exact',
          changedFromInstalled: true,
          detailAvailable: false,
          canRestoreOriginal: false,
        },
      })),
    };
    render(
      <LocalPreviewNodeInspector
        applyPackageContentAction={vi.fn(async () => true)}
        applySwitchAction={vi.fn(async () => true)}
        loadEntryContentDetail={vi.fn(async () => detail())}
        node={candidateNode}
        setPackageIntent={vi.fn(async () => true)}
      />,
    );

    expect(screen.getByText('内容状态可用 → 与原版一致'))
      .toBeInTheDocument();
    expect(screen.queryByText('内容无法确认')).not.toBeInTheDocument();
  });

  it('preserves mobile document scrolling by avoiding overscroll containment in base styles', () => {
    const cssPath = resolve(__dirname, 'local-preview-inspector.module.css');
    const cssContent = readFileSync(cssPath, 'utf8');
    const root = postcss.parse(cssContent);

    let baseNodeInspectorRule: postcss.Rule | undefined;
    let desktopMediaRule: postcss.AtRule | undefined;

    root.each((node) => {
      if (node.type === 'rule' && node.selector === '.nodeInspector') {
        baseNodeInspectorRule = node;
      }
      if (node.type === 'atrule' && node.name === 'media' && node.params.includes('min-width: 64rem')) {
        desktopMediaRule = node;
      }
    });

    expect(baseNodeInspectorRule).toBeDefined();
    const baseDecls = new Map<string, string>();
    baseNodeInspectorRule?.walkDecls((decl) => {
      baseDecls.set(decl.prop, decl.value);
    });

    // Mobile / base styling must not trap or intercept vertical scrolling:
    // It must NOT have overflow-y: auto (which would make it a scroll container on mobile)
    // and must NOT have overscroll-behavior: contain (which blocks parent/page scrolling).
    expect(baseDecls.get('overflow-y')).not.toBe('auto');
    expect(baseDecls.get('overscroll-behavior')).toBeUndefined();
    expect(baseDecls.get('overscroll-behavior-y')).not.toBe('contain');

    // Desktop column is a fixed-height layout and enables scrolling:
    expect(desktopMediaRule).toBeDefined();
    let desktopNodeInspectorHasOverflowYAuto = false;
    desktopMediaRule?.walkRules('.nodeInspector', (rule) => {
      rule.walkDecls('overflow-y', (decl) => {
        if (decl.value === 'auto') {
          desktopNodeInspectorHasOverflowYAuto = true;
        }
      });
    });
    expect(desktopNodeInspectorHasOverflowYAuto).toBe(true);
  });
});

