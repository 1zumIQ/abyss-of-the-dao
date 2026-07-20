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
    <aside className="c-config-issues" role="alert" aria-labelledby="configuration-issues-title">
      <div>
        <h3 className="c-config-issues__title" id="configuration-issues-title">
          存在冲突，当前配置未改变
        </h3>
        <p className="c-config-issues__description">
          依赖解析不会自动关闭任何节点。请关闭冲突的其中一方，或保留当前配置。
        </p>
      </div>
      <ul className="c-config-issues__list">
        {issues.map((issue, index) => (
          <li key={`${issue.code}:${index}`}>{issue.message}</li>
        ))}
      </ul>
      <div className="c-config-issues__actions">
        {conflictIds.map((nodeId) => (
          <Button
            key={nodeId}
            type="button"
            variant="destructive"
            disabled={pending}
            onClick={() => onDisableNode(nodeId)}
          >
            关闭『{labelFor(nodeId)}』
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
