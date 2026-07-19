'use client';

import { Button } from '@daoyuan/ui/button';

import type { ResolverIssueV1 } from '@/modules/resolution/domain';

export interface ConfigurationIssuePanelProps {
  issues: readonly ResolverIssueV1[];
  labelFor: (nodeId: string) => string;
  onDisableNode: (nodeId: string) => void;
  onKeepCurrent: () => void;
  pending: boolean;
}

function conflictNodeIds(issues: readonly ResolverIssueV1[]): readonly string[] {
  return [...new Set(issues.flatMap((issue) => (
    issue.code === 'NODE_CONFLICT'
      ? issue.declarations.flatMap(({ declaredById, targetId }) => [declaredById, targetId])
      : []
  )))].sort();
}

export function ConfigurationIssuePanel({
  issues,
  labelFor,
  onDisableNode,
  onKeepCurrent,
  pending,
}: ConfigurationIssuePanelProps) {
  const conflictIds = conflictNodeIds(issues).filter((id) => id !== 'daoyuan.core');

  return (
    <aside className="c-configuration-issues" role="alert" aria-labelledby="configuration-issues-title">
      <div>
        <p>Resolution blocked</p>
        <h3 id="configuration-issues-title">旧有效配置尚未改变</h3>
        <span>
          Resolver 不会替你静默关闭节点。请明确关闭冲突一方，或保留当前配置。
        </span>
      </div>
      <ul>
        {issues.map((issue, index) => (
          <li key={`${issue.code}:${index}`}>{issue.message}</li>
        ))}
      </ul>
      <div className="c-configuration-issues__actions">
        {conflictIds.map((nodeId) => (
          <Button
            key={nodeId}
            type="button"
            variant="destructive"
            disabled={pending}
            onClick={() => onDisableNode(nodeId)}
          >
            关闭“{labelFor(nodeId)}”
          </Button>
        ))}
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={onKeepCurrent}
        >
          保留当前配置
        </Button>
      </div>
    </aside>
  );
}
