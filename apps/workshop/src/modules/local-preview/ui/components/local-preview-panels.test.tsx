/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type {
  LocalPreviewDiagnosticOverlayViewModelV1,
  LocalPreviewUnifiedDiffViewModelV1,
} from '@/modules/local-preview/ui/view-model';

import { LocalPreviewDiagnosticOverlay } from './LocalPreviewDiagnosticOverlay';
import { LocalPreviewUnifiedDiff } from './LocalPreviewUnifiedDiff';

function conflictOverlay(): LocalPreviewDiagnosticOverlayViewModelV1 {
  return {
    state: 'conflict',
    title: '发现需要处理的冲突',
    description: '图中只高亮已证明的最小冲突关系。',
    ariaLive: 'polite',
    items: [{
      code: 'DECLARED_CONFLICT',
      severity: 'blocked',
      title: '启用的内容命中冲突声明',
      description: '冲突关系已在合并图中标出。',
      nodeIds: ['package:one', 'package:two'],
      edgeIds: ['conflict:one<->two'],
      unresolvedRelationIds: [],
      accessibleText: '启用的内容命中冲突声明。冲突关系已在合并图中标出。',
    }, {
      code: 'UNAVAILABLE_PACKAGE_RELEASE',
      severity: 'blocked',
      title: '方案中仍有不可用的包版本',
      description: '不可用版本不能形成新的有效方案。',
      nodeIds: ['package:other'],
      edgeIds: [],
      unresolvedRelationIds: [],
      accessibleText: '方案中仍有不可用的包版本。',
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
    accessibleText: '发现需要处理的冲突。图中只高亮已证明的最小冲突关系。',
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
        beforeEnabled: true,
        afterEnabled: false,
        hardPinned: true,
        hardExcluded: false,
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

describe('LocalPreviewDiagnosticOverlay', () => {
  it('labels the proven minimum conflict without hiding independent blockers', () => {
    const { container } = render(
      <LocalPreviewDiagnosticOverlay overlay={conflictOverlay()} />,
    );

    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByText('已证明的最小冲突范围：2 个节点，1 条可见关系，0 条待确认关系'))
      .toBeInTheDocument();
    expect(container.querySelector('[data-diagnostic-code="DECLARED_CONFLICT"]'))
      .toBeInTheDocument();
    expect(container.querySelector('[data-diagnostic-code="UNAVAILABLE_PACKAGE_RELEASE"]'))
      .toBeInTheDocument();
    expect(screen.getAllByText('阻断')).toHaveLength(2);
  });

  it('does not describe derived conflict references as a proven minimum', () => {
    const overlay = conflictOverlay();
    render(<LocalPreviewDiagnosticOverlay overlay={{
      ...overlay,
      minimumConflict: {
        ...overlay.minimumConflict!,
        explicit: false,
      },
    }} />);

    expect(screen.getByText('当前冲突范围：2 个节点，1 条可见关系，0 条待确认关系'))
      .toBeInTheDocument();
    expect(screen.getByText('图中标出当前发现的冲突关系；尚未取得可收窄的最小冲突证明。'))
      .toBeInTheDocument();
    expect(screen.queryByText(/已证明的最小冲突范围/)).not.toBeInTheDocument();
  });
});

describe('LocalPreviewUnifiedDiff', () => {
  it('groups current-to-proposed changes in one readable view', () => {
    render(<LocalPreviewUnifiedDiff diff={changedDiff()} />);

    expect(screen.getByRole('heading', { name: '将更换版本' })).toBeInTheDocument();
    expect(screen.getByText('v1.0.0 → v2.0.0')).toBeInTheDocument();
    expect(screen.getAllByText('启用 → 停用')).toHaveLength(2);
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
          beforeEnabled: true,
          afterEnabled: true,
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

    expect(screen.getByRole('heading', { name: '当前没有准备中的调整' }))
      .toBeInTheDocument();
    expect(screen.getByText('选择 package、版本或开关后，变化会统一显示在这里。'))
      .toBeInTheDocument();
  });
});
