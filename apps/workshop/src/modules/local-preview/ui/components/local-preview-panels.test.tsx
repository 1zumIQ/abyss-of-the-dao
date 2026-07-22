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
      accessibleText: '启用的内容互相冲突。请查看图中标出的关系。',
    }, {
      code: 'UNAVAILABLE_PACKAGE_RELEASE',
      severity: 'blocked',
      title: '选择中包含不可用版本',
      description: '请移除不可用的版本。',
      nodeIds: ['package:other'],
      edgeIds: [],
      unresolvedRelationIds: [],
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
  it('shows every actionable conflict without exposing proof internals', () => {
    const { container } = render(
      <LocalPreviewDiagnosticOverlay overlay={conflictOverlay()} />,
    );

    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
    expect(screen.queryByText(/最小冲突|节点|可见关系/u)).not.toBeInTheDocument();
    expect(container.querySelector('[data-diagnostic-code="DECLARED_CONFLICT"]'))
      .toBeInTheDocument();
    expect(container.querySelector('[data-diagnostic-code="UNAVAILABLE_PACKAGE_RELEASE"]'))
      .toBeInTheDocument();
    expect(screen.getAllByText('需处理')).toHaveLength(2);
  });

  it('keeps derived conflict bookkeeping out of user copy', () => {
    const overlay = conflictOverlay();
    render(<LocalPreviewDiagnosticOverlay overlay={{
      ...overlay,
      minimumConflict: {
        ...overlay.minimumConflict!,
        explicit: false,
      },
    }} />);

    expect(screen.getByText('请处理下方标出的冲突。')).toBeInTheDocument();
    expect(screen.queryByText(/冲突范围|最小冲突|证明/u)).not.toBeInTheDocument();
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

    expect(screen.getByRole('heading', { name: '还没有调整' }))
      .toBeInTheDocument();
    expect(screen.getByText('调整版本或开关后，变化会显示在这里。'))
      .toBeInTheDocument();
  });
});
