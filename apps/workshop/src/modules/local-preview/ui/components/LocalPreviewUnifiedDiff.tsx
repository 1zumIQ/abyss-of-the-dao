'use client';

import { Badge } from '@daoyuan/ui/badge';
import { cn } from '@daoyuan/ui/cn';
import { useId } from 'react';

import type {
  LocalPreviewUnifiedDiffGroupIdV1,
  LocalPreviewUnifiedDiffViewModelV1,
  LocalPreviewUnifiedEntryDiffItemV1,
  LocalPreviewUnifiedNodeDiffItemV1,
} from '@/modules/local-preview/ui/view-model';
import { WorkshopSectionHead } from '@/modules/shell/ui/WorkshopSectionHead';

import styles from './local-preview-visuals.module.css';

export interface LocalPreviewUnifiedDiffProps {
  diff: LocalPreviewUnifiedDiffViewModelV1;
  className?: string;
}

function enabledLabel(value: boolean | null): string {
  if (value === true) return '启用';
  if (value === false) return '停用';
  return '待确认';
}

function versionTransition(item: LocalPreviewUnifiedNodeDiffItemV1): string {
  if (item.beforeVersion === null && item.afterVersion === null) return '版本待确认';
  if (item.componentReplacement) return `当前方案 → v${item.afterVersion}`;
  if (item.beforeVersion === null) {
    return `${item.kind === 'component' ? '未激活' : '未安装'} → v${item.afterVersion}`;
  }
  if (item.afterVersion === null) {
    return `v${item.beforeVersion} → ${item.kind === 'component' ? '停用' : '移除'}`;
  }
  return `v${item.beforeVersion} → v${item.afterVersion}`;
}

function runtimeStatusLabel(
  value: LocalPreviewUnifiedNodeDiffItemV1['afterRuntimeStatus'],
  kind: LocalPreviewUnifiedNodeDiffItemV1['kind'],
): string {
  if (value === 'enabled') return '已启用';
  if (value === 'mixed') return '部分启用';
  if (value === 'disabled') return '全部停用';
  if (value === 'unknown') return '待确认';
  return kind === 'component' ? '未激活' : '未安装';
}

function runtimeTransition(item: LocalPreviewUnifiedNodeDiffItemV1): string {
  return `${runtimeStatusLabel(item.beforeRuntimeStatus, item.kind)} → ${runtimeStatusLabel(item.afterRuntimeStatus, item.kind)}`;
}

function entryTransition(item: LocalPreviewUnifiedEntryDiffItemV1): string {
  if (item.change === 'added') return `不存在 → ${enabledLabel(item.afterEnabled)}`;
  if (item.change === 'removed') return `${enabledLabel(item.beforeEnabled)} → 移除`;
  if (item.componentReplacement) return '当前组件正文 → 所选组件正文';
  const enabled = item.beforeEnabled === item.afterEnabled
    ? null
    : `${enabledLabel(item.beforeEnabled)} → ${enabledLabel(item.afterEnabled)}`;
  const content = item.contentChangedFromInstalled
    ? '本地正文 → 原版正文'
    : null;
  return [enabled, content].filter(Boolean).join('；');
}

function groupBadgeVariant(
  groupId: LocalPreviewUnifiedDiffGroupIdV1,
): 'secondary' | 'outline' | 'destructive' {
  if (groupId === 'removed') return 'destructive';
  return groupId === 'added' ? 'secondary' : 'outline';
}

export function LocalPreviewUnifiedDiff({
  diff,
  className,
}: LocalPreviewUnifiedDiffProps) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className={cn(styles.unifiedDiff, className)}
    >
      <WorkshopSectionHead
        actions={diff.summary.hasChanges ? (
          <>
            <Badge variant="outline">{diff.summary.changedNodes} 项调整</Badge>
            <Badge variant="outline">{diff.summary.changedEntries} 个条目</Badge>
          </>
        ) : undefined}
        actionsLabel="差异统计"
        headingId={headingId}
        title="调整内容"
      />

      {!diff.summary.hasChanges ? (
        <div className={styles.unifiedDiff__empty}>
          <h3>还没有调整</h3>
          <p>调整版本或开关后，变化会显示在这里。</p>
        </div>
      ) : (
        <div className={styles.unifiedDiff__groups}>
          {diff.groups.map((group) => (
            <section
              aria-labelledby={`${headingId}-${group.groupId}`}
              className={styles.unifiedDiffGroup}
              data-group={group.groupId}
              key={group.groupId}
            >
              <div className={styles.unifiedDiffGroup__head}>
                <h3 id={`${headingId}-${group.groupId}`}>{group.label}</h3>
                <Badge variant={groupBadgeVariant(group.groupId)}>{group.items.length}</Badge>
              </div>
              <div className={styles.unifiedDiffGroup__items}>
                {group.items.map((item) => (
                  <article className={styles.unifiedDiffItem} key={item.nodeId}>
                    <div className={styles.unifiedDiffItem__head}>
                      <div className={styles.unifiedDiffItem__identity}>
                        <Badge variant={item.kind === 'component' ? 'secondary' : 'outline'}>
                          {item.kind === 'component' ? '组件' : '扩展'}
                        </Badge>
                        <h4>{item.title}</h4>
                      </div>
                      <span className={styles.unifiedDiffItem__status}>{item.statusLabel}</span>
                    </div>
                    <dl className={styles.unifiedDiffItem__facts}>
                      <div>
                        <dt>版本</dt>
                        <dd>{versionTransition(item)}</dd>
                      </div>
                      <div>
                        <dt>运行状态</dt>
                        <dd>{runtimeTransition(item)}</dd>
                      </div>
                    </dl>
                    {item.hardPinned || item.hardExcluded ? (
                      <ul className={styles.unifiedDiffItem__intent} aria-label="明确意图">
                        {item.hardPinned ? <li>版本已锁定</li> : null}
                        {item.hardExcluded ? <li>已明确移除</li> : null}
                      </ul>
                    ) : null}
                    {item.entryGroups.length > 0 ? (
                      <div className={styles.unifiedDiffEntries}>
                        {item.entryGroups.map((entryGroup) => (
                          <section key={entryGroup.groupId}>
                            <h5>{entryGroup.label}</h5>
                            <ul>
                              {entryGroup.items.map((entry) => (
                                <li key={`${entry.kind}:${entry.entryId}`}>
                                  <code>{entry.entryId}</code>
                                  <span>{entry.kind}</span>
                                  <strong>{entryTransition(entry)}</strong>
                                </li>
                              ))}
                            </ul>
                          </section>
                        ))}
                      </div>
                    ) : null}
                  </article>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
