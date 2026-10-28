/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { describe, expect, it, vi } from 'vitest';

import type {
  LocalPreviewInteractionEntryContentDetailV1,
  LocalPreviewInteractionNodeV1,
} from '@daoyuan/previewer/view-model';

import { LocalPreviewNodeInspector, type LocalPreviewNodeInspectorProps } from './LocalPreviewNodeInspector';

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
    label: { kind: 'named', name: '检查器测试包' },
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
      notRunning: false,
      replacesLocalContent: false,
      editable: true,
      canResetSwitchDefault: true,
      content: {
        installedStatus: 'modified',
        nextStatus: 'modified',
        changedFromInstalled: false,
        detailAvailable: true,
        canRestoreOriginal: true,
      },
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
    label: { kind: 'named', name: '检查器测试组件' },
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
      label: "Content",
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

const inertProps = {
  applyPackageContentAction: async () => true,
  applySwitchAction: async () => true,
  loadEntryContentDetail: async () => detail(),
  setPackageIntent: async () => true,
} satisfies Omit<LocalPreviewNodeInspectorProps, 'node'>;

describe('LocalPreviewNodeInspector', () => {
  it('localizes both automatic package and opening preset notices supplied by the projection', () => {
    render(
      <LocaleProvider>
        <LocalPreviewNodeInspector
          {...inertProps}
          node={{ ...node(), notice: { unusedAutomaticPackage: true, openingPresetCount: 3 } }}
        />
      </LocaleProvider>,
    );

    try {
      expect(screen.getByText(/Contains 3 opening presets/u))
        .toHaveTextContent(/检查器测试包 is automatically installed/u);

      act(() => setClientLocale('zh'));

      expect(screen.getByText(/含 3 份开局预设/u))
        .toHaveTextContent(/检查器测试包为自动安装/u);
      expect(screen.queryByText(/Contains 3 opening presets/u)).not.toBeInTheDocument();
    } finally {
      act(() => setClientLocale('en'));
    }
  });

  it('closes ordinary component membership independently from runtime status', async () => {
    const applySwitchAction = vi.fn(async () => true);
    const rendered = render(
      <LocalPreviewNodeInspector
        {...inertProps}
        applySwitchAction={applySwitchAction}
        node={ordinaryComponentNode()}
      />,
    );

    expect(screen.queryByRole('switch', { name: "检查器测试组件 toggle" }))
      .not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: "Deactivate 检查器测试组件" }));
    await waitFor(() => expect(applySwitchAction).toHaveBeenCalledWith({
      kind: 'set-owner-activation',
      target: { kind: 'component', id: 'daoyuan.inspector_component' },
      enabled: false,
    }));

    rendered.rerender(
      <LocalPreviewNodeInspector
        {...inertProps}
        applySwitchAction={applySwitchAction}
        node={ordinaryComponentNode(false)}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: "Activate 检查器测试组件" }));
    await waitFor(() => expect(applySwitchAction).toHaveBeenLastCalledWith({
      kind: 'set-owner-activation',
      target: { kind: 'component', id: 'daoyuan.inspector_component' },
      enabled: true,
    }));
  });

  it('keeps switch resets and content restores as separate ID-only actions', async () => {
    const applySwitchAction = vi.fn(async () => true);
    const applyPackageContentAction = vi.fn(async () => true);
    const setPackageIntent = vi.fn(async () => true);
    render(
      <LocalPreviewNodeInspector
        {...inertProps}
        applyPackageContentAction={applyPackageContentAction}
        applySwitchAction={applySwitchAction}
        node={node()}
        setPackageIntent={setPackageIntent}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: "检查器测试包 toggle" }));
    });
    await waitFor(() => expect(applySwitchAction).toHaveBeenCalledWith({
      kind: 'set-owner-activation',
      target: { kind: 'package', id: PACKAGE_ID },
      enabled: false,
    }));

    await act(async () => {
      fireEvent.click(screen.getByRole('button', {
        name: "Restore 检查器测试包 default toggle",
      }));
    });
    await waitFor(() => expect(applySwitchAction).toHaveBeenCalledWith({
      kind: 'reset-node-switch-defaults',
      target: { kind: 'package', id: PACKAGE_ID },
    }));

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: "Restore all" }));
    });
    await waitFor(() => expect(applyPackageContentAction).toHaveBeenCalledWith(
      PACKAGE_ID,
      '1.2.3',
      { kind: 'restore-package-original' },
    ));

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: "Restore original" }));
    });
    await waitFor(() => expect(applyPackageContentAction).toHaveBeenCalledWith(
      PACKAGE_ID,
      '1.2.3',
      { kind: 'restore-entry-original', entryId: ENTRY_ID },
    ));
    expect(applySwitchAction).not.toHaveBeenCalledWith(expect.objectContaining({
      kind: 'restore-package-original',
    }));

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: `Pin v${VERSION}` }));
    });
    await waitFor(() => expect(setPackageIntent).toHaveBeenCalledWith(
      PACKAGE_ID,
      { operation: 'pin', version: VERSION },
    ));

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: "Remove 检查器测试包" }));
    });
    await waitFor(() => expect(setPackageIntent).toHaveBeenCalledWith(
      PACKAGE_ID,
      { operation: 'remove' },
    ));
  });

  it('loads only the selected entry bounded content detail and collapses on toggle', async () => {
    const loadEntryContentDetail = vi.fn(async () => detail());
    render(
      <LocalPreviewNodeInspector
        {...inertProps}
        loadEntryContentDetail={loadEntryContentDetail}
        node={node()}
      />,
    );

    const toggle = screen.getByRole('button', { name: "View content changes" });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);

    await waitFor(() => expect(loadEntryContentDetail).toHaveBeenCalledWith(
      { packageId: PACKAGE_ID, version: VERSION, entryId: ENTRY_ID },
      { signal: expect.any(AbortSignal) },
    ));
    expect(await screen.findByRole('heading', { name: "Content" })).toBeInTheDocument();
    expect(screen.getByText('local')).toBeInTheDocument();
    expect(screen.getByText('original')).toBeInTheDocument();
    expect(screen.queryByText(/sourceIndex|locator|marker/u)).not.toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('heading', { name: "Content" })).not.toBeInTheDocument();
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
        {...inertProps}
        node={twoEntryNode}
      />,
    );

    const [firstToggle, secondToggle] = screen.getAllByRole('button', {
      name: "View content changes",
    });
    fireEvent.click(firstToggle!);
    expect(await screen.findByRole('heading', { name: "Content" })).toBeInTheDocument();

    fireEvent.click(secondToggle!);

    expect(await screen.findAllByRole('heading', { name: "Content" })).toHaveLength(1);
    expect(firstToggle).toHaveAttribute('aria-expanded', 'false');
    expect(secondToggle).toHaveAttribute('aria-expanded', 'true');
  });

  it('settles consecutive toggles on the latest expanded selection', async () => {
    render(<LocalPreviewNodeInspector {...inertProps} node={node()} />);
    const toggle = screen.getByRole('button', { name: "View content changes" });

    act(() => {
      toggle.click();
      toggle.click();
    });

    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: "Collapse content changes" }))
      .not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(await screen.findByRole('heading', { name: "Content" })).toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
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
        {...inertProps}
        loadEntryContentDetail={loadEntryContentDetail}
        node={node()}
      />,
    );

    const toggle = screen.getByRole('button', { name: "View content changes" });
    fireEvent.click(toggle);

    // A failed read may be a deterministic capacity fact, so the panel never
    // offers a retry; it names the recovery that does re-read the entry.
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("Close and reopen this entry");
    expect(screen.queryByRole('button', { name: "Retry" })).not.toBeInTheDocument();

    fireEvent.click(toggle);
    fireEvent.click(toggle);

    expect(await screen.findByRole('heading', { name: "Content" })).toBeInTheDocument();
    expect(loadEntryContentDetail).toHaveBeenCalledTimes(2);
  });

  it('disables mutations while checking without presenting a verdict', () => {
    render(
      <LocalPreviewNodeInspector
        {...inertProps}
        checking
        node={node()}
      />,
    );

    expect(screen.getByText("Updating preview…"))
      .toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Restore all" })).toBeDisabled();
    expect(screen.getByRole('switch', { name: `${ENTRY_ID} toggle` })).toBeDisabled();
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
        {...inertProps}
        node={unavailableNode}
      />,
    );

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getAllByText("Enabled")).not.toHaveLength(0);
    expect(screen.queryByText("View content changes")).not.toBeInTheDocument();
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
        {...inertProps}
        node={paginatedNode}
      />,
    );

    expect(screen.getByText(`${ENTRY_ID}-1`)).toBeInTheDocument();
    expect(screen.queryByText(`${ENTRY_ID}-7`)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: "Next page" }));

    expect(screen.queryByText(`${ENTRY_ID}-1`)).not.toBeInTheDocument();
    expect(screen.getByText(`${ENTRY_ID}-7`)).toBeInTheDocument();
  });

  it.each([
    ['package', VERSION, null, 'v1.2.3'],
    ['component', VERSION, 'ordinary', 'v1.2.3'],
    ['package', null, null, "Not installed yet"],
    ['component', null, 'ordinary', "Not activated yet"],
    ['component', null, 'role-pool', "Not switched yet"],
  ] as const)('describes %s current membership at version %s', (kind, installed, componentRole, label) => {
    const fixture = kind === 'component' ? ordinaryComponentNode() : node();
    render(<LocalPreviewNodeInspector
      {...inertProps}
      componentRole={componentRole}
      node={{
        ...fixture,
        canPinVersion: false,
        entries: [],
        versions: { installed, next: VERSION },
        membership: { installed: installed !== null, next: true },
      }}
    />);
    expect(screen.getByText(label)).toBeInTheDocument();
    if (installed === null) expect(screen.queryByText('v1.2.3')).not.toBeInTheDocument();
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
        {...inertProps}
        node={unchangedNode}
      />,
    );

    expect(screen.getByRole('heading', { name: ENTRY_TITLE })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: `${ENTRY_TITLE} toggle` }))
      .toBeInTheDocument();
    expect(screen.queryByText(NAMED_ENTRY_ID)).not.toBeInTheDocument();
    expect(screen.getByText("Matches original")).toBeInTheDocument();
    expect(screen.queryByText("Installed")).not.toBeInTheDocument();
    expect(screen.queryByText("Original default")).not.toBeInTheDocument();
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
        {...inertProps}
        node={titledNode}
      />,
    );

    expect(screen.getByRole('heading', { name: '贝拉的世界书条目' }))
      .toBeInTheDocument();
    expect(screen.queryByText(ENTRY_ID)).not.toBeInTheDocument();
  });

  it('shows missing-entry recovery guidance in both locales', () => {
    const baseNode = node();
    const missingNode: LocalPreviewInteractionNodeV1 = {
      ...baseNode,
      canRestoreAllOriginal: false,
      contentStatus: 'missing',
      entries: baseNode.entries.map((entry) => ({
        ...entry,
        title: ENTRY_TITLE,
        enabled: { installed: null, next: true, default: true },
        canResetSwitchDefault: false,
        content: {
          installedStatus: 'missing',
          nextStatus: 'exact',
          changedFromInstalled: true,
          detailAvailable: false,
          canRestoreOriginal: false,
        },
      })),
    };
    render(
      <LocaleProvider>
        <LocalPreviewNodeInspector {...inertProps} node={missingNode} />
      </LocaleProvider>,
    );

    try {
      expect(screen.getByText('Local entry missing; save the plan to restore it')).toBeInTheDocument();
      expect(screen.queryByText('Checking content')).not.toBeInTheDocument();

      act(() => setClientLocale('zh'));

      expect(screen.getByText('本地条目缺失，保存方案后恢复')).toBeInTheDocument();
      expect(screen.queryByText('内容检查中')).not.toBeInTheDocument();
    } finally {
      act(() => setClientLocale('en'));
    }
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
        {...inertProps}
        node={candidateNode}
      />,
    );

    expect(screen.getByText("Content available → Matches original"))
      .toBeInTheDocument();
    expect(screen.queryByText("Content cannot be verified")).not.toBeInTheDocument();
  });

});
