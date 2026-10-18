/** @vitest-environment jsdom */

import {
  act,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { describe, expect, it } from 'vitest';

import type {
  LocalPreviewDiagnosticOverlayViewModelV1,
  LocalPreviewResolutionExplanationV1,
  LocalPreviewGraphViewModelV1,
  LocalPreviewUnifiedDiffViewModelV1,
  LocalPreviewUnifiedEntryDiffGroupV1,
  LocalPreviewUnifiedEntryDiffItemV1,
  LocalPreviewUnifiedNodeDiffItemV1,
} from '@/modules/local-preview/ui/view-model';

import { LocalPreviewDiagnosticOverlay } from './LocalPreviewDiagnosticOverlay';
import { LocalPreviewUnifiedDiff } from './LocalPreviewUnifiedDiff';

function overlayVerdict(overlay: LocalPreviewDiagnosticOverlayViewModelV1): LocalPreviewGraphViewModelV1['verdict'] {
  const diagnosticCodes = overlay.items.map((item) => item.code);
  if (overlay.state === 'checking' || overlay.state === 'no-verdict') {
    return { status: 'no-verdict', verdict: null, reason: overlay.state === 'checking' ? 'checking' : 'pending-card-context', diagnosticCodes };
  }
  return { status: 'verdict', verdict: overlay.state === 'clear' ? 'valid' : overlay.state === 'warning' ? 'valid-with-warnings' : 'invalid', reason: null, diagnosticCodes };
}

const diagnosticNodes = [{
  nodeId: 'package:one',
  label: { kind: 'named' as const, name: '春日主题包' },
}, {
  nodeId: 'package:two',
  label: { kind: 'named' as const, name: '夜间主题包' },
}, {
  nodeId: 'package:other',
  label: { kind: 'named' as const, name: '旧版扩展' },
}] as const;

function conflictOverlay(): LocalPreviewDiagnosticOverlayViewModelV1 {
  return {
    state: 'conflict',
    ariaLive: 'polite',
    items: [{
      code: 'DECLARED_CONFLICT',
      severity: 'blocked',
      nodeIds: ['package:one', 'package:two'],
      edgeIds: ['conflict:one<->two'],
      unresolvedRelationIds: [],
      explanations: [],
    }, {
      code: 'UNAVAILABLE_PACKAGE_RELEASE',
      severity: 'blocked',
      nodeIds: ['package:other'],
      edgeIds: [],
      unresolvedRelationIds: [],
      explanations: [],
    }],
    minimumConflict: {
      explicit: true,
      nodeIds: ['package:one', 'package:two'],
      edgeIds: ['conflict:one<->two'],
      unresolvedRelationIds: [],
    },
    highlightedNodeIds: ['package:one', 'package:other', 'package:two'],
    highlightedEdgeIds: ['conflict:one<->two'],
    highlightedUnresolvedRelationIds: [],
  };
}

function clearOverlay(): LocalPreviewDiagnosticOverlayViewModelV1 {
  return {
    state: 'clear',
    ariaLive: 'polite',
    items: [],
    minimumConflict: null,
    highlightedNodeIds: [],
    highlightedEdgeIds: [],
    highlightedUnresolvedRelationIds: [],
  };
}

function warningOverlay(): LocalPreviewDiagnosticOverlayViewModelV1 {
  return {
    state: 'warning',
    ariaLive: 'polite',
    items: [{
      code: 'MODIFIED_LOCAL_CONTENT',
      severity: 'warning',
      nodeIds: ['package:one'],
      edgeIds: [],
      unresolvedRelationIds: [],
      explanations: [],
    }, {
      code: 'EXTERNAL_SCOPE_UNVERIFIED',
      severity: 'warning',
      nodeIds: [],
      edgeIds: [],
      unresolvedRelationIds: [],
      explanations: [],
    }],
    minimumConflict: null,
    highlightedNodeIds: ['package:one'],
    highlightedEdgeIds: [],
    highlightedUnresolvedRelationIds: [],
  };
}

function changedDiff(): LocalPreviewUnifiedDiffViewModelV1 {
  return {
    groups: [{
      groupId: 'version-changed',
      items: [{
        nodeId: 'package:dlc:daoyuan.feature',
        kind: 'package',
        ownerId: 'dlc:daoyuan.feature',
        label: { kind: 'named' as const, name: '功能包' },
        groupId: 'version-changed',
        beforeVersion: '1.0.0',
        afterVersion: '2.0.0',
        beforeRuntimeStatus: 'enabled',
        afterRuntimeStatus: 'disabled',
        beforeInstallationOwnership: 'manual',
        afterInstallationOwnership: 'manual',
        hardPinned: true,
        hardExcluded: false,
        componentReplacement: false,
        provenance: 'user',
        entryGroups: [{
          groupId: 'enabled-changed',
          items: [{
            entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789aba',
            kind: 'regex',
            change: 'enabled-changed',
            beforeEnabled: true,
            afterEnabled: false,
            beforeDefaultEnabled: true,
            afterDefaultEnabled: true,
          }],
        }],
        status: { kind: 'version-changed' },
      }],
    }],
    summary: {
      hasChanges: true,
      changedNodes: 1,
      changedEntries: 1,
      unchangedNodes: 2,
    },
  };
}

function entryRows(
  count: number,
): readonly LocalPreviewUnifiedEntryDiffItemV1[] {
  return Array.from({ length: count }, (_, index) => ({
    entryId: `entry_${String(index + 1).padStart(2, '0')}`,
    kind: 'regex',
    change: 'enabled-changed',
    beforeEnabled: true,
    afterEnabled: false,
    beforeDefaultEnabled: true,
    afterDefaultEnabled: true,
  }));
}

/** entryCounts determines each changed node row count for per-node pagination checks. */
function entryHeavyDiff(
  entryCounts: readonly number[],
): LocalPreviewUnifiedDiffViewModelV1 {
  const base = changedDiff();
  const group = base.groups[0]!;
  const template = group.items[0]!;
  const items = entryCounts.map((
    entryCount,
    index,
  ): LocalPreviewUnifiedNodeDiffItemV1 => {
    const rows = entryRows(entryCount);
    const split = Math.ceil(rows.length / 2);
    const groups = [{
      groupId: 'enabled-changed',
      items: rows.slice(0, split),
    }, {
      groupId: 'content-changed',
      items: rows.slice(split),
    }] satisfies readonly LocalPreviewUnifiedEntryDiffGroupV1[];
    return {
      ...template,
      nodeId: `package:node-${index + 1}`,
      label: { kind: 'named' as const, name: `功能包${index + 1}` },
      hardPinned: false,
      entryGroups: groups.filter((entryGroup) => entryGroup.items.length > 0),
    };
  });
  return {
    groups: [{ ...group, items }],
    summary: {
      ...base.summary,
      changedNodes: items.length,
      changedEntries: entryCounts.reduce(
        (count, entryCount) => count + entryCount,
        0,
      ),
    },
  };
}

const removedDependencyExplanation: LocalPreviewResolutionExplanationV1 = {
  kind: 'dependency',
  source: { kind: 'named', name: '春日主题包' },
  sourceVersions: { items: ['1.0.0'], total: 1 },
  target: { kind: 'named', name: '夜间主题包' },
  ranges: { items: ['^2.0.0'], total: 1 },
  targetRemoved: true,
  matchingVersions: { items: [], total: 0 },
};

function unsatisfiableOverlay(
  explanations: readonly LocalPreviewResolutionExplanationV1[],
): LocalPreviewDiagnosticOverlayViewModelV1 {
  return {
    ...conflictOverlay(),
    state: 'blocked',
    items: [{
      code: 'DEPENDENCY_UNSATISFIABLE',
      severity: 'blocked',
      nodeIds: ['package:one', 'package:two'],
      edgeIds: [],
      unresolvedRelationIds: [],
      explanations,
    }],
  };
}

describe('LocalPreviewDiagnosticOverlay', () => {
  it('separates blockers from preserved changes and shows local evidence without graph nodes', () => {
    const blocked = conflictOverlay();
    render(<LocalPreviewDiagnosticOverlay verdict={overlayVerdict({
      ...blocked,
      items: [{
        ...blocked.items[0]!,
        code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS',
        titleVariant: 'id-name-mismatch',
        nodeIds: [],
        details: [{
          kind: 'locator-candidate', expectedName: '世界设定', position: 3, name: '我的设定',
          id: '7', idMatches: true, nameMatches: false,
        }],
        omittedDetailCount: 2,
      }, warningOverlay().items[0]!],
    })} nodes={[]} overlay={{
      ...blocked,
      items: [{
        ...blocked.items[0]!,
        code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS',
        titleVariant: 'id-name-mismatch',
        nodeIds: [],
        details: [{
          kind: 'locator-candidate', expectedName: '世界设定', position: 3, name: '我的设定',
          id: '7', idMatches: true, nameMatches: false,
        }],
        omittedDetailCount: 2,
      }, warningOverlay().items[0]!],
    }} />);
    const blockers = screen.getByRole('region', { name: "Resolve first" });
    const warnings = screen.getByRole('region', { name: "Notice" });
    expect(within(blockers).getByText("Entry ID and name differ")).toBeInTheDocument();
    expect(within(blockers).getByText(/candidate.*我的设定/iu)).toBeInTheDocument();
    expect(within(blockers).getByText(/Another 2.*location or environment details are hidden/u)).toBeInTheDocument();
    expect(within(warnings).getByText("Extension content has local modifications")).toBeInTheDocument();
    expect(within(warnings).queryByText("Entry ID and name differ")).not.toBeInTheDocument();
  });

  it('shows dependency resolution explanations in the existing diagnostic item', () => {
    const overlay = unsatisfiableOverlay([removedDependencyExplanation]);
    render(
      <LocalPreviewDiagnosticOverlay verdict={overlayVerdict(overlay)}
        nodes={diagnosticNodes}
        overlay={overlay}
      />,
    );

    expect(screen.getByText(
      "“春日主题包” v1.0.0 requires “夜间主题包” matching ^2.0.0, but “夜间主题包” is scheduled for removal.",
    )).toBeInTheDocument();
    expect(screen.getByText("Change versions, restore required installation items, or adjust the selection."))
      .toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      "“春日主题包” v1.0.0 requires “夜间主题包” matching ^2.0.0",
    );
  });

  it('writes resolution explanations in the active locale', () => {
    const overlay = unsatisfiableOverlay([removedDependencyExplanation, {
      kind: 'no-versions',
      node: { kind: 'unrecognized', subject: 'package' },
      lockedVersion: null,
      removed: false,
    }]);
    render(
      <LocaleProvider>
        <LocalPreviewDiagnosticOverlay verdict={overlayVerdict(overlay)}
          nodes={diagnosticNodes}
          overlay={overlay}
        />
      </LocaleProvider>,
    );
    act(() => setClientLocale('zh'));
    try {
      expect(screen.getByText(
        '“春日主题包” v1.0.0 需要“夜间主题包”满足 ^2.0.0，但“夜间主题包”已准备移除。',
      )).toBeInTheDocument();
      expect(screen.getByText(
        '“未识别的扩展”在当前锁定、移除和版本要求下没有可选版本。',
      )).toBeInTheDocument();
    } finally {
      act(() => setClientLocale('en'));
    }
  });

  it('shows every actionable conflict without exposing proof internals', () => {
    render(
      <LocalPreviewDiagnosticOverlay verdict={overlayVerdict(conflictOverlay())}
        nodes={diagnosticNodes}
        overlay={conflictOverlay()}
      />,
    );

    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByText("Enabled content conflicts")).toBeInTheDocument();
    expect(screen.getByText("Selection includes unavailable versions")).toBeInTheDocument();
    expect(screen.getByText("Dependencies")).toBeInTheDocument();
    expect(screen.getByText("Content status")).toBeInTheDocument();
  });

  it('announces a clear verdict without an empty details control', () => {
    const overlay = clearOverlay();
    render(
      <LocalPreviewDiagnosticOverlay verdict={overlayVerdict(overlay)} nodes={diagnosticNodes} overlay={overlay} />,
    );

    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByRole('heading', { name: "Checks completed" })).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('keeps card-selection guidance visible when there are no findings to expand', () => {
    const overlay = { ...clearOverlay(), state: 'no-verdict' as const };
    render(
      <LocalPreviewDiagnosticOverlay verdict={overlayVerdict(overlay)} nodes={[]} overlay={overlay} />,
    );

    expect(screen.getByRole('heading', { name: 'Select a character card' })).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent(/check installed extensions/u);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('expands action-required verdicts by default but still folds back on demand', () => {
    render(
      <LocalPreviewDiagnosticOverlay verdict={overlayVerdict(conflictOverlay())}
        nodes={diagnosticNodes}
        overlay={conflictOverlay()}
      />,
    );

    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.getByText("Resolve the highlighted conflicts below.")).toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: "Collapse, 2 notices" });
    expect(toggle)
      .toHaveAttribute('aria-expanded', 'true');
    expect(within(toggle).getByText('2')).toBeInTheDocument();

    fireEvent.click(toggle);

    expect(screen.queryByText("Resolve the highlighted conflicts below.")).not.toBeInTheDocument();
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Expand, 2 notices" }))
      .toBeInTheDocument();
  });

  it('groups warnings with user-facing categories and affected content', () => {
    const warnings = warningOverlay();
    const overlay = {
      ...warnings,
      items: warnings.items.map((item, index) => index === 0
        ? { ...item, nodeIds: diagnosticNodes.map((node) => node.nodeId) }
        : item),
    };
    render(
      <LocalPreviewDiagnosticOverlay verdict={overlayVerdict(overlay)}
        nodes={diagnosticNodes}
        overlay={overlay}
      />,
    );

    expect(screen.getByText("Checks passed")).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: "2 items need attention" })).toBeInTheDocument();
    expect(screen.getByText("Content status")).toBeInTheDocument();
    expect(screen.getByText("Check coverage")).toBeInTheDocument();
    expect(screen.getByText("Impact: 春日主题包, 夜间主题包 and 1 other item")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Collapse, 2 notices" }))
      .toBeInTheDocument();
  });
});

function renderFloating(overlay: LocalPreviewDiagnosticOverlayViewModelV1) {
  return render(
    <LocalPreviewDiagnosticOverlay
      nodes={diagnosticNodes}
      overlay={overlay}
      variant="floating"
      verdict={overlayVerdict(overlay)}
    />,
  );
}

describe('LocalPreviewDiagnosticOverlay floating report', () => {
  it('renders nothing without findings so the surrounding chrome owns the verdict', () => {
    const { container } = renderFloating(clearOverlay());

    expect(container).toBeEmptyDOMElement();
  });

  it('keeps warnings behind the notice trigger until requested', () => {
    renderFloating(warningOverlay());

    const trigger = screen.getByRole('button', { name: "Expand, 2 notices" });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText("Check coverage")).not.toBeInTheDocument();

    fireEvent.click(trigger);

    expect(screen.getByRole('button', { name: "Collapse, 2 notices" }))
      .toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText("Check coverage")).toBeInTheDocument();
  });

  it('opens blocking conflicts by default and closes back to its trigger', () => {
    renderFloating(conflictOverlay());

    expect(screen.getByText("Resolve the highlighted conflicts below.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: "Close notices" }));

    expect(screen.queryByText("Resolve the highlighted conflicts below.")).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Expand, 2 notices" })).toHaveFocus();
  });
});

describe('LocalPreviewUnifiedDiff', () => {
  it('groups current-to-proposed changes in one readable view', () => {
    render(<LocalPreviewUnifiedDiff diff={changedDiff()} />);

    expect(screen.getByRole('heading', { name: "Will change version" })).toBeInTheDocument();
    expect(screen.getByText("Will replace v1.0.0 with v2.0.0")).toBeInTheDocument();
    expect(screen.getByText('v1.0.0 → v2.0.0')).toBeInTheDocument();
    expect(screen.getByText("Enabled → All disabled")).toBeInTheDocument();
    expect(screen.getByText("Enable → Deactivate")).toBeInTheDocument();
    expect(screen.getByText("Version locked")).toBeInTheDocument();
    expect(screen.getByText('entry_01890d57-02d8-7cc1-98a1-123456789aba'))
      .toBeInTheDocument();
  });

  it('updates headings, entry kinds and compound transitions in the active locale', () => {
    const base = changedDiff();
    const group = base.groups[0]!;
    const item = group.items[0]!;
    const entryGroup = item.entryGroups[0]!;
    const entry = entryGroup.items[0]!;
    const kinds = ['worldbook', 'character', 'regex', 'unknown'] as const;
    const diff: LocalPreviewUnifiedDiffViewModelV1 = {
      ...base,
      groups: [{
        ...group,
        items: [{
          ...item,
          entryGroups: [{
            ...entryGroup,
            items: kinds.map((kind, index) => ({
              ...entry,
              entryId: `entry_${kind}`,
              kind,
              contentChangedFromInstalled: index === 0,
            })),
          }],
        }],
      }],
      summary: { ...base.summary, changedEntries: kinds.length },
    };
    render(<LocaleProvider><LocalPreviewUnifiedDiff diff={diff} /></LocaleProvider>);

    try {
      for (const label of ['Worldbook', 'Character', 'Regex', 'Unknown entry']) {
        expect(screen.getByText(label)).toBeInTheDocument();
      }
      expect(screen.getByText(/Enable → Deactivate; Local content → Original content/u))
        .toBeInTheDocument();

      act(() => setClientLocale('zh'));

      expect(screen.getByRole('heading', { name: '将更换版本' })).toBeInTheDocument();
      expect(screen.getByText(/从 v1.0.0 更换为 v2.0.0/u)).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: '条目调整' })).toBeInTheDocument();
      expect(screen.getByText('已启用 → 全部停用')).toBeInTheDocument();
      for (const label of ['世界书', '角色', 'Regex', '未知条目']) {
        expect(screen.getByText(label)).toBeInTheDocument();
      }
      expect(screen.getByText(/启用 → 停用；本地正文 → 原版正文/u)).toBeInTheDocument();
      for (const rawKind of kinds) {
        expect(screen.queryByText(rawKind)).not.toBeInTheDocument();
      }
    } finally {
      act(() => setClientLocale('en'));
    }
  });

  it('updates fallback headings and switch labels while preserving authored names', () => {
    const base = changedDiff();
    const group = base.groups[0]!;
    const item = group.items[0]!;
    const diff: LocalPreviewUnifiedDiffViewModelV1 = {
      ...base,
      groups: [{
        ...group,
        items: [{
          ...item,
          entryGroups: [],
          status: { kind: 'switch', from: { kind: 'named', name: 'Authored legacy pool' } },
        }, {
          ...item,
          nodeId: 'component:private.current-role-pool',
          ownerId: 'private.current-role-pool',
          kind: 'component',
          label: { kind: 'unrecognized', subject: 'component' },
          entryGroups: [],
          status: { kind: 'switch', from: { kind: 'unrecognized', subject: 'component' } },
        }],
      }],
      summary: { ...base.summary, changedNodes: 2, changedEntries: 0 },
    };
    render(<LocaleProvider><LocalPreviewUnifiedDiff diff={diff} /></LocaleProvider>);

    try {
      expect(screen.getByRole('heading', { name: '功能包' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Unrecognized character card component' }))
        .toBeInTheDocument();
      expect(screen.getByText(/switch from Authored legacy pool/u)).toBeInTheDocument();
      expect(screen.getByText(/switch from Unrecognized character card component/u))
        .toBeInTheDocument();

      act(() => setClientLocale('zh'));

      expect(screen.getByRole('heading', { name: '功能包' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: '未识别的角色卡组件' })).toBeInTheDocument();
      expect(screen.getByText(/从 Authored legacy pool 切换/u)).toBeInTheDocument();
      expect(screen.getByText(/从 未识别的角色卡组件 切换/u)).toBeInTheDocument();
      expect(document.body).not.toHaveTextContent(/private\.|Unrecognized/u);
    } finally {
      act(() => setClientLocale('en'));
    }
  });

  it('describes content restoration without pretending the switch changed', () => {
    const base = changedDiff();
    const group = base.groups[0]!;
    const item = group.items[0]!;
    const entryGroup = item.entryGroups[0]!;
    const entry = entryGroup.items[0]!;
    render(<LocalPreviewUnifiedDiff diff={{
      ...base,
      groups: [{
        ...group,
        items: [{
          ...item,
          beforeRuntimeStatus: 'enabled',
          afterRuntimeStatus: 'enabled',
          entryGroups: [{
            ...entryGroup,
            items: [{
              ...entry,
              beforeEnabled: true,
              afterEnabled: true,
              contentChangedFromInstalled: true,
            }],
          }],
        }],
      }],
    }} />);

    expect(screen.getByText("Local content → Original content")).toBeInTheDocument();
  });

  it('renders a useful empty diff state', () => {
    render(<LocalPreviewUnifiedDiff diff={{
      groups: [],
      summary: {
        hasChanges: false,
        changedNodes: 0,
        changedEntries: 0,
        unchangedNodes: 2,
      },
    }} />);

    expect(screen.getByRole('heading', { name: "No adjustments yet" }))
      .toBeInTheDocument();
  });

  it('paginates a changed node that carries more than one page of entry rows', () => {
    render(<LocalPreviewUnifiedDiff diff={entryHeavyDiff([9])} />);

    expect(screen.getAllByRole('listitem')).toHaveLength(6);
    expect(screen.getByText('entry_06')).toBeInTheDocument();
    expect(screen.queryByText('entry_07')).not.toBeInTheDocument();
    // Entries are numbered consecutively by group, and group labels remain through pagination.
    expect(screen.getByRole('heading', { name: "Entry adjusted" })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: "Component content replaced" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: "Next page" }));

    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByText('entry_09')).toBeInTheDocument();
    expect(screen.queryByText('entry_01')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Next page" })).toBeDisabled();
    expect(screen.getByRole('heading', { name: "Entry adjusted" })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: "Component content replaced" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: "Previous page" }));

    expect(screen.getByText('entry_01')).toBeInTheDocument();
    expect(screen.queryByText('entry_09')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Previous page" })).toBeDisabled();
  });

  it('renders no pager while every changed node fits on one page', () => {
    render(<LocalPreviewUnifiedDiff diff={entryHeavyDiff([1, 6])} />);

    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(screen.getAllByRole('listitem')).toHaveLength(7);
    expect(screen.getByText('entry_06')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Previous page" })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Next page" })).not.toBeInTheDocument();
  });

  it('keeps entry rows bounded per node when the diff carries many nodes', () => {
    render(
      <LocalPreviewUnifiedDiff
        diff={entryHeavyDiff(Array.from({ length: 40 }, () => 7))}
      />,
    );

    const items = screen.getAllByRole('article');
    expect(items).toHaveLength(40);
    for (const item of items) {
      expect(within(item).getAllByRole('listitem')).toHaveLength(6);
    }
    expect(screen.getAllByRole('listitem')).toHaveLength(40 * 6);
    expect(screen.getAllByRole('heading', { level: 4 })).toHaveLength(40);
    expect(screen.getByRole('heading', { name: '功能包40' })).toBeInTheDocument();
  });

  it('returns every changed node to its first page when the diff content changes', () => {
    const { rerender } = render(<LocalPreviewUnifiedDiff diff={entryHeavyDiff([9])} />);

    fireEvent.click(screen.getByRole('button', { name: "Next page" }));
    expect(screen.getByText('entry_09')).toBeInTheDocument();

    rerender(<LocalPreviewUnifiedDiff diff={entryHeavyDiff([13])} />);

    expect(screen.getByText('entry_01')).toBeInTheDocument();
    expect(screen.queryByText('entry_09')).not.toBeInTheDocument();
  });
});
