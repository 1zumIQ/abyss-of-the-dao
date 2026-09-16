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
  LocalPreviewUnifiedDiffViewModelV1,
  LocalPreviewUnifiedEntryDiffGroupV1,
  LocalPreviewUnifiedEntryDiffItemV1,
  LocalPreviewUnifiedNodeDiffItemV1,
} from '@/modules/local-preview/ui/view-model';

import { LocalPreviewDiagnosticOverlay } from './LocalPreviewDiagnosticOverlay';
import { LocalPreviewUnifiedDiff } from './LocalPreviewUnifiedDiff';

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
    title: '发现冲突',
    description: '请处理下方标出的冲突。',
    ariaLive: 'polite',
    items: [{
      code: 'DECLARED_CONFLICT',
      severity: 'blocked',
      title: '启用的内容互相冲突',
      description: '请查看图中标出的关系。',
      nodeIds: ['package:one', 'package:two'],
      edgeIds: ['conflict:one<->two'],
      unresolvedRelationIds: [],
      explanations: [],
      accessibleText: '启用的内容互相冲突。请查看图中标出的关系。',
    }, {
      code: 'UNAVAILABLE_PACKAGE_RELEASE',
      severity: 'blocked',
      title: '选择中包含不可用版本',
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
    title: '检查通过',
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
    title: '2 项需留意',
    description: '可以继续调整。',
    ariaLive: 'polite',
    items: [{
      code: 'MODIFIED_LOCAL_CONTENT',
      severity: 'warning',
      title: '扩展内容有本地修改',
      description: '这些修改会保留，可在调整差异中查看。',
      nodeIds: ['package:one'],
      edgeIds: [],
      unresolvedRelationIds: [],
      explanations: [],
      accessibleText: '扩展内容有本地修改。这些修改会保留。',
    }, {
      code: 'EXTERNAL_SCOPE_UNVERIFIED',
      severity: 'warning',
      title: '请在 SillyTavern 中确认效果',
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
      label: '将更换版本',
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
            accessibleText: '条目从启用调整为停用',
          }],
        }],
        statusLabel: '将从 v1.0.0 更换为 v2.0.0',
        accessibleText: '功能包，将从 v1.0.0 更换为 v2.0.0',
      }],
    }],
    summary: {
      hasChanges: true,
      changedNodes: 1,
      changedEntries: 1,
      unchangedNodes: 2,
      accessibleText: '共 1 项调整，其中 1 个条目发生变化',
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
    accessibleText: '条目从启用调整为停用',
  }));
}

/** 每个变更节点的条目行数由 entryCounts 决定,用于验证按节点分页。 */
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
      label: '条目调整',
      items: rows.slice(0, split),
    }, {
      groupId: 'content-changed',
      label: '组件正文替换',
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
    render(<LocalPreviewDiagnosticOverlay nodes={[]} overlay={{
      ...blocked,
      items: [{
        ...blocked.items[0]!,
        code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS',
        title: '条目 ID 与名称不一致',
        nodeIds: [],
        details: ['世界设定：预期 ID 7；候选名称「我的设定」，读取位置第 3 项。'],
        omittedDetailCount: 2,
      }, warningOverlay().items[0]!],
    }} />);
    const blockers = screen.getByRole('region', { name: '需要先处理' });
    const warnings = screen.getByRole('region', { name: '提醒' });
    expect(within(blockers).getByText('条目 ID 与名称不一致')).toBeInTheDocument();
    expect(within(blockers).getByText(/候选名称「我的设定」/u)).toBeInTheDocument();
    expect(within(blockers).getByText(/另有 2 条定位或环境信息未显示/u)).toBeInTheDocument();
    expect(within(warnings).getByText('扩展内容有本地修改')).toBeInTheDocument();
    expect(within(warnings).queryByText('条目 ID 与名称不一致')).not.toBeInTheDocument();
  });

  it('shows dependency resolution explanations in the existing diagnostic item', () => {
    const overlay = conflictOverlay();
    render(
      <LocalPreviewDiagnosticOverlay
        nodes={diagnosticNodes}
        overlay={{
          ...overlay,
          state: 'blocked',
          title: '暂时无法继续',
          description: '请先处理以下问题。',
          items: [{
            code: 'DEPENDENCY_UNSATISFIABLE',
            severity: 'blocked',
            title: '找不到兼容的版本组合',
            description: '请更换版本、恢复需要的安装项或调整选择。',
            nodeIds: ['package:one', 'package:two'],
            edgeIds: [],
            unresolvedRelationIds: [],
            explanations: [
              '“春日主题包” v1.0.0 需要“夜间主题包”满足 ^2.0.0，但后者已准备移除。',
            ],
            accessibleText: '找不到兼容的版本组合。以下条件无法同时满足。“春日主题包”需要“夜间主题包”。',
          }],
        }}
      />,
    );

    expect(screen.getByText('以下条件无法同时满足：')).toBeInTheDocument();
    expect(screen.getByText(
      '“春日主题包” v1.0.0 需要“夜间主题包”满足 ^2.0.0，但后者已准备移除。',
    )).toBeInTheDocument();
    expect(screen.getByText('请更换版本、恢复需要的安装项或调整选择。'))
      .toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      '“春日主题包” v1.0.0 需要“夜间主题包”满足 ^2.0.0',
    );
  });

  it('shows every actionable conflict without exposing proof internals', () => {
    render(
      <LocalPreviewDiagnosticOverlay
        nodes={diagnosticNodes}
        overlay={conflictOverlay()}
      />,
    );

    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
    expect(screen.queryByText(/最小冲突|节点|可见关系/u)).not.toBeInTheDocument();
    expect(screen.getByText('启用的内容互相冲突')).toBeInTheDocument();
    expect(screen.getByText('选择中包含不可用版本')).toBeInTheDocument();
    expect(screen.getByText('依赖关系')).toBeInTheDocument();
    expect(screen.getByText('内容状态')).toBeInTheDocument();
  });

  it('keeps derived conflict bookkeeping out of user copy', () => {
    const overlay = conflictOverlay();
    render(
      <LocalPreviewDiagnosticOverlay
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

    expect(screen.getByText('请处理下方标出的冲突。')).toBeInTheDocument();
    expect(screen.queryByText(/冲突范围|最小冲突|证明/u)).not.toBeInTheDocument();
  });

  it('collapses the diagnostic description and item list behind the toggle by default when there is nothing actionable', () => {
    const overlay = clearOverlay();
    render(
      <LocalPreviewDiagnosticOverlay nodes={diagnosticNodes} overlay={overlay} />,
    );

    expect(screen.getByRole('status')).toBeInTheDocument();
    // verdict summary line is always rendered so AT users know the verdict;
    // description and items live behind the toggle so the clear verdict keeps
    // a one-line footprint instead of always-on prose.
    expect(screen.getByRole('heading', { name: '检查通过' })).toBeInTheDocument();
    expect(screen.queryByText('没有发现需要处理的问题。')).not.toBeInTheDocument();

    const toggle = screen.getByRole('button', { name: '展开' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);

    expect(screen.getByText('没有发现需要处理的问题。')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '收起' }))
      .toHaveAttribute('aria-expanded', 'true');
  });

  it('expands action-required verdicts by default but still folds back on demand', () => {
    render(
      <LocalPreviewDiagnosticOverlay
        nodes={diagnosticNodes}
        overlay={conflictOverlay()}
      />,
    );

    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.getByText('请处理下方标出的冲突。')).toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: '收起，2 项提示' });
    expect(toggle)
      .toHaveAttribute('aria-expanded', 'true');
    expect(within(toggle).getByText('2')).toBeInTheDocument();

    fireEvent.click(toggle);

    expect(screen.queryByText('请处理下方标出的冲突。')).not.toBeInTheDocument();
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '展开，2 项提示' }))
      .toBeInTheDocument();
  });

  it('groups warnings with user-facing categories and affected content', () => {
    render(
      <LocalPreviewDiagnosticOverlay
        nodes={diagnosticNodes}
        overlay={warningOverlay()}
      />,
    );

    expect(screen.getByText('检查通过')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '2 项需留意' })).toBeInTheDocument();
    expect(screen.getByText('内容状态')).toBeInTheDocument();
    expect(screen.getByText('检查范围')).toBeInTheDocument();
    expect(screen.getByText('影响：春日主题包')).toBeInTheDocument();
    expect(screen.queryByText(/MODIFIED|EXTERNAL|诊断码/u)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '收起，2 项提示' }))
      .toBeInTheDocument();
  });
});

describe('LocalPreviewUnifiedDiff', () => {
  it('groups current-to-proposed changes in one readable view', () => {
    render(<LocalPreviewUnifiedDiff diff={changedDiff()} />);

    expect(screen.getByRole('heading', { name: '将更换版本' })).toBeInTheDocument();
    expect(screen.getByText('v1.0.0 → v2.0.0')).toBeInTheDocument();
    expect(screen.getByText('已启用 → 全部停用')).toBeInTheDocument();
    expect(screen.getByText('启用 → 停用')).toBeInTheDocument();
    expect(screen.getByText('版本已锁定')).toBeInTheDocument();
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

    expect(screen.getByText('本地正文 → 原版正文')).toBeInTheDocument();
  });

  it('renders a useful empty diff state', () => {
    render(<LocalPreviewUnifiedDiff diff={{
      groups: [],
      summary: {
        hasChanges: false,
        changedNodes: 0,
        changedEntries: 0,
        unchangedNodes: 2,
        accessibleText: '当前没有准备中的调整',
      },
    }} />);

    expect(screen.getByRole('heading', { name: '还没有调整' }))
      .toBeInTheDocument();
    expect(screen.getByText('调整版本或开关后，变化会显示在这里。'))
      .toBeInTheDocument();
  });

  it('paginates a changed node that carries more than one page of entry rows', () => {
    render(<LocalPreviewUnifiedDiff diff={entryHeavyDiff([9])} />);

    const pager = screen.getByLabelText('功能包1条目分页');
    expect(pager).toHaveTextContent('已显示至 6 / 9');
    expect(screen.getAllByRole('listitem')).toHaveLength(6);
    expect(screen.getByText('entry_06')).toBeInTheDocument();
    expect(screen.queryByText('entry_07')).not.toBeInTheDocument();
    // 条目按分组连续编号,分组标签在分页时始终保留。
    expect(screen.getByRole('heading', { name: '条目调整' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '组件正文替换' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '下一页' }));

    expect(pager).toHaveTextContent('已显示至 9 / 9');
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByText('entry_09')).toBeInTheDocument();
    expect(screen.queryByText('entry_01')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '下一页' })).toBeDisabled();
    expect(screen.getByRole('heading', { name: '条目调整' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '组件正文替换' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '上一页' }));

    expect(screen.getByText('entry_01')).toBeInTheDocument();
    expect(screen.queryByText('entry_09')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '上一页' })).toBeDisabled();
  });

  it('renders no pager while every changed node fits on one page', () => {
    render(<LocalPreviewUnifiedDiff diff={entryHeavyDiff([1, 6])} />);

    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(screen.getAllByRole('listitem')).toHaveLength(7);
    expect(screen.getByText('entry_06')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '上一页' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '下一页' })).not.toBeInTheDocument();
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
    expect(screen.getByLabelText('功能包40条目分页'))
      .toHaveTextContent('已显示至 6 / 7');
  });

  it('returns every changed node to its first page when the diff content changes', () => {
    const { rerender } = render(<LocalPreviewUnifiedDiff diff={entryHeavyDiff([9])} />);

    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    expect(screen.getByText('entry_09')).toBeInTheDocument();

    rerender(<LocalPreviewUnifiedDiff diff={entryHeavyDiff([13])} />);

    expect(screen.getByLabelText('功能包1条目分页'))
      .toHaveTextContent('已显示至 6 / 13');
    expect(screen.getByText('entry_01')).toBeInTheDocument();
    expect(screen.queryByText('entry_09')).not.toBeInTheDocument();
  });
});
