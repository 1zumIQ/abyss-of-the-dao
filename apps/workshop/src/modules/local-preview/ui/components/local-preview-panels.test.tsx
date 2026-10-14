/** @vitest-environment jsdom */

import {
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type {
  LocalPreviewDiagnosticOverlayViewModelV1,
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
  title: '春日主题包',
}, {
  nodeId: 'package:two',
  title: '夜间主题包',
}, {
  nodeId: 'package:other',
  title: '旧版扩展',
}] as const;

function conflictOverlay(): LocalPreviewDiagnosticOverlayViewModelV1 {
  return {
    state: 'conflict',
    title: "Conflicts found",
    description: "Resolve the highlighted conflicts below.",
    ariaLive: 'polite',
    items: [{
      code: 'DECLARED_CONFLICT',
      severity: 'blocked',
      title: "Enabled content conflicts",
      description: "Review the highlighted graph relations.",
      nodeIds: ['package:one', 'package:two'],
      edgeIds: ['conflict:one<->two'],
      unresolvedRelationIds: [],
      explanations: [],
      accessibleText: '启用的内容互相冲突。请查看图中标出的关系。',
    }, {
      code: 'UNAVAILABLE_PACKAGE_RELEASE',
      severity: 'blocked',
      title: "Selection includes unavailable versions",
      description: '请移除不可用的版本。',
      nodeIds: ['package:other'],
      edgeIds: [],
      unresolvedRelationIds: [],
      explanations: [],
      accessibleText: '选择中包含不可用版本。',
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
    accessibleText: '发现冲突。请处理下方标出的冲突。',
  };
}

function clearOverlay(): LocalPreviewDiagnosticOverlayViewModelV1 {
  return {
    state: 'clear',
    title: "Checks passed",
    description: '没有发现需要处理的问题。',
    ariaLive: 'polite',
    items: [],
    minimumConflict: null,
    highlightedNodeIds: [],
    highlightedEdgeIds: [],
    highlightedUnresolvedRelationIds: [],
    accessibleText: '检查通过。没有发现需要处理的问题。',
  };
}

function warningOverlay(): LocalPreviewDiagnosticOverlayViewModelV1 {
  return {
    state: 'warning',
    title: "2 items need attention",
    description: "You can continue adjusting.",
    ariaLive: 'polite',
    items: [{
      code: 'MODIFIED_LOCAL_CONTENT',
      severity: 'warning',
      title: "Extension content has local modifications",
      description: "These modifications are retained and can be reviewed in the adjustment differences.",
      nodeIds: ['package:one'],
      edgeIds: [],
      unresolvedRelationIds: [],
      explanations: [],
      accessibleText: '扩展内容有本地修改。这些修改会保留。',
    }, {
      code: 'EXTERNAL_SCOPE_UNVERIFIED',
      severity: 'warning',
      title: "Verify the effects in SillyTavern",
      description: '角色卡之外的插件和运行环境无法在这里检查。',
      nodeIds: [],
      edgeIds: [],
      unresolvedRelationIds: [],
      explanations: [],
      accessibleText: '请在 SillyTavern 中确认效果。',
    }],
    minimumConflict: null,
    highlightedNodeIds: ['package:one'],
    highlightedEdgeIds: [],
    highlightedUnresolvedRelationIds: [],
    accessibleText: '2 项需留意。可以继续调整。',
  };
}

function changedDiff(): LocalPreviewUnifiedDiffViewModelV1 {
  return {
    groups: [{
      groupId: 'version-changed',
      label: "Will change version",
      items: [{
        nodeId: 'package:dlc:daoyuan.feature',
        kind: 'package',
        ownerId: 'dlc:daoyuan.feature',
        title: '功能包',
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
          label: '开关调整',
          items: [{
            entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789aba',
            kind: 'regex',
            change: 'enabled-changed',
            beforeEnabled: true,
            afterEnabled: false,
            beforeDefaultEnabled: true,
            afterDefaultEnabled: true,
            accessibleText: "Change 条目 from 启用 to 停用",
          }],
        }],
        statusLabel: "Will replace v1.0.0 with v2.0.0",
        accessibleText: '功能包，将从 v1.0.0 更换为 v2.0.0',
      }],
    }],
    summary: {
      hasChanges: true,
      changedNodes: 1,
      changedEntries: 1,
      unchangedNodes: 2,
      accessibleText: "1 adjustments in total, affecting 1 entries",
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
    accessibleText: "Change 条目 from 启用 to 停用",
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
      label: "Entry adjusted",
      items: rows.slice(0, split),
    }, {
      groupId: 'content-changed',
      label: "Component content replaced",
      items: rows.slice(split),
    }] satisfies readonly LocalPreviewUnifiedEntryDiffGroupV1[];
    return {
      ...template,
      nodeId: `package:node-${index + 1}`,
      title: `功能包${index + 1}`,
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

describe('LocalPreviewDiagnosticOverlay', () => {
  it('separates blockers from preserved changes and shows local evidence without graph nodes', () => {
    const blocked = conflictOverlay();
    render(<LocalPreviewDiagnosticOverlay verdict={overlayVerdict({
      ...blocked,
      items: [{
        ...blocked.items[0]!,
        code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS',
        title: "Entry ID and name differ",
        nodeIds: [],
        details: ['世界设定：预期 ID 7；Candidate name "我的设定"，读取位置第 3 项。'],
        omittedDetailCount: 2,
      }, warningOverlay().items[0]!],
    })} nodes={[]} overlay={{
      ...blocked,
      items: [{
        ...blocked.items[0]!,
        code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS',
        title: "Entry ID and name differ",
        nodeIds: [],
        details: ['世界设定：预期 ID 7；Candidate name "我的设定"，读取位置第 3 项。'],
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
    const overlay = conflictOverlay();
    render(
      <LocalPreviewDiagnosticOverlay verdict={overlayVerdict({
          ...overlay,
          state: 'blocked',
          title: "Cannot continue yet",
          description: '请先处理以下问题。',
          items: [{
            code: 'DEPENDENCY_UNSATISFIABLE',
            severity: 'blocked',
            title: "No compatible version combination found",
            description: "Change versions, restore required installation items, or adjust the selection.",
            nodeIds: ['package:one', 'package:two'],
            edgeIds: [],
            unresolvedRelationIds: [],
            explanations: [
              "“春日主题包” v1.0.0 requires “夜间主题包” matching ^2.0.0，但后者已准备移除。",
            ],
            accessibleText: '找不到兼容的版本组合。以下条件无法同时满足。“春日主题包”需要“夜间主题包”。',
          }],
        })}
        nodes={diagnosticNodes}
        overlay={{
          ...overlay,
          state: 'blocked',
          title: "Cannot continue yet",
          description: '请先处理以下问题。',
          items: [{
            code: 'DEPENDENCY_UNSATISFIABLE',
            severity: 'blocked',
            title: "No compatible version combination found",
            description: "Change versions, restore required installation items, or adjust the selection.",
            nodeIds: ['package:one', 'package:two'],
            edgeIds: [],
            unresolvedRelationIds: [],
            explanations: [
              "“春日主题包” v1.0.0 requires “夜间主题包” matching ^2.0.0，但后者已准备移除。",
            ],
            accessibleText: '找不到兼容的版本组合。以下条件无法同时满足。“春日主题包”需要“夜间主题包”。',
          }],
        }}
      />,
    );

    expect(screen.getByText("These requirements cannot be satisfied together:")).toBeInTheDocument();
    expect(screen.getByText(
      "“春日主题包” v1.0.0 requires “夜间主题包” matching ^2.0.0，但后者已准备移除。",
    )).toBeInTheDocument();
    expect(screen.getByText("Change versions, restore required installation items, or adjust the selection."))
      .toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      "“春日主题包” v1.0.0 requires “夜间主题包” matching ^2.0.0",
    );
  });

  it('shows every actionable conflict without exposing proof internals', () => {
    render(
      <LocalPreviewDiagnosticOverlay verdict={overlayVerdict(conflictOverlay())}
        nodes={diagnosticNodes}
        overlay={conflictOverlay()}
      />,
    );

    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
    expect(screen.queryByText(/minimal conflict|nodes|visible relations/iu)).not.toBeInTheDocument();
    expect(screen.getByText("Enabled content conflicts")).toBeInTheDocument();
    expect(screen.getByText("Selection includes unavailable versions")).toBeInTheDocument();
    expect(screen.getByText("Dependencies")).toBeInTheDocument();
    expect(screen.getByText("Content status")).toBeInTheDocument();
  });

  it('keeps derived conflict bookkeeping out of user copy', () => {
    const overlay = conflictOverlay();
    render(
      <LocalPreviewDiagnosticOverlay verdict={overlayVerdict({
          ...overlay,
          minimumConflict: {
            ...overlay.minimumConflict!,
            explicit: false,
          },
        })}
        nodes={diagnosticNodes}
        overlay={{
          ...overlay,
          minimumConflict: {
            ...overlay.minimumConflict!,
            explicit: false,
          },
        }}
      />,
    );

    expect(screen.getByText("Resolve the highlighted conflicts below.")).toBeInTheDocument();
    expect(screen.queryByText(/conflict range|minimal conflict|proof/iu)).not.toBeInTheDocument();
  });

  it('collapses the diagnostic description and item list behind the toggle by default when there is nothing actionable', () => {
    const overlay = clearOverlay();
    render(
      <LocalPreviewDiagnosticOverlay verdict={overlayVerdict(overlay)} nodes={diagnosticNodes} overlay={overlay} />,
    );

    expect(screen.getByRole('status')).toBeInTheDocument();
    // verdict summary line is always rendered so AT users know the verdict;
    // description and items live behind the toggle so the clear verdict keeps
    // a one-line footprint instead of always-on prose.
    expect(screen.getByRole('heading', { name: "Checks completed" })).toBeInTheDocument();
    expect(screen.queryByText('No issues found.')).not.toBeInTheDocument();

    const toggle = screen.getByRole('button', { name: "Expand" });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);

    expect(screen.getByText('No issues found.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Collapse" }))
      .toHaveAttribute('aria-expanded', 'true');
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
    expect(screen.getByText("Impact:春日主题包, 夜间主题包 and 1 other item")).toBeInTheDocument();
    expect(screen.queryByText(/MODIFIED|EXTERNAL|diagnostic code/iu)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Collapse, 2 notices" }))
      .toBeInTheDocument();
  });
});

describe('LocalPreviewUnifiedDiff', () => {
  it('groups current-to-proposed changes in one readable view', () => {
    render(<LocalPreviewUnifiedDiff diff={changedDiff()} />);

    expect(screen.getByRole('heading', { name: "Will change version" })).toBeInTheDocument();
    expect(screen.getByText('v1.0.0 → v2.0.0')).toBeInTheDocument();
    expect(screen.getByText("Enabled → All disabled")).toBeInTheDocument();
    expect(screen.getByText("Enable → Deactivate")).toBeInTheDocument();
    expect(screen.getByText("Version locked")).toBeInTheDocument();
    expect(screen.getByText('entry_01890d57-02d8-7cc1-98a1-123456789aba'))
      .toBeInTheDocument();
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
        accessibleText: "No pending adjustments",
      },
    }} />);

    expect(screen.getByRole('heading', { name: "No adjustments yet" }))
      .toBeInTheDocument();
    expect(screen.getByText("Version and toggle changes appear here after you adjust them."))
      .toBeInTheDocument();
  });

  it('paginates a changed node that carries more than one page of entry rows', () => {
    render(<LocalPreviewUnifiedDiff diff={entryHeavyDiff([9])} />);

    const pager = screen.getByLabelText("功能包1 entry pages");
    expect(pager).toHaveTextContent("Showing through 6 / 9");
    expect(screen.getAllByRole('listitem')).toHaveLength(6);
    expect(screen.getByText('entry_06')).toBeInTheDocument();
    expect(screen.queryByText('entry_07')).not.toBeInTheDocument();
    // Entries are numbered consecutively by group, and group labels remain through pagination.
    expect(screen.getByRole('heading', { name: "Entry adjusted" })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: "Component content replaced" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: "Next page" }));

    expect(pager).toHaveTextContent("Showing through 9 / 9");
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
    expect(screen.getByLabelText("功能包40 entry pages"))
      .toHaveTextContent("Showing through 6 / 7");
  });

  it('returns every changed node to its first page when the diff content changes', () => {
    const { rerender } = render(<LocalPreviewUnifiedDiff diff={entryHeavyDiff([9])} />);

    fireEvent.click(screen.getByRole('button', { name: "Next page" }));
    expect(screen.getByText('entry_09')).toBeInTheDocument();

    rerender(<LocalPreviewUnifiedDiff diff={entryHeavyDiff([13])} />);

    expect(screen.getByLabelText("功能包1 entry pages"))
      .toHaveTextContent("Showing through 6 / 13");
    expect(screen.getByText('entry_01')).toBeInTheDocument();
    expect(screen.queryByText('entry_09')).not.toBeInTheDocument();
  });
});
