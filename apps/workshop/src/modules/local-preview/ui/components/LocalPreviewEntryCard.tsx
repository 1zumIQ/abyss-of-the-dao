'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { ChevronDown, RotateCcw } from 'lucide-react';
import { useId, type ReactNode } from 'react';

import type {
  LocalPreviewInteractionEntryV2,
} from '@/modules/local-preview/ui/view-model';

import { LocalPreviewStatusPoint } from './LocalPreviewStatusPoint';
import {
  enabledLabel,
  enabledTone,
  entryFacts,
  entryTitle,
} from './local-preview-entry';
import styles from './local-preview-inspector.module.css';

const entryKindLabels = Object.freeze({
  worldbook: '世界书',
  character: '角色',
  regex: 'Regex',
  unknown: '未知条目',
});

export interface LocalPreviewEntryCardProps {
  entry: LocalPreviewInteractionEntryV2;
  ownerKind: 'component' | 'package';
  /** 变更互斥期(checking/待处理),禁用全部变更动作。 */
  mutationDisabled: boolean;
  detailOpen: boolean;
  /** 展开时渲染在卡片底部行之下的内容差异面板。 */
  detailPanel: ReactNode;
  onToggleDetail(): void;
  onSwitchToggle(next: boolean): void;
  onResetSwitchDefault(): void;
  onRestoreOriginal(): void;
}

export function LocalPreviewEntryCard({
  entry,
  ownerKind,
  mutationDisabled,
  detailOpen,
  detailPanel,
  onToggleDetail,
  onSwitchToggle,
  onResetSwitchDefault,
  onRestoreOriginal,
}: LocalPreviewEntryCardProps) {
  const title = entryTitle(entry);
  const detailPanelId = useId();
  const facts = entryFacts(entry);
  const unchanged = facts.length === 1 && facts[0]?.summary === true;
  const switchAvailable = entry.editable && entry.enabled.next !== null;
  const canRestoreOriginal = ownerKind === 'package'
    && entry.content.canRestoreOriginal;
  const hasActions = canRestoreOriginal || entry.content.detailAvailable;

  return (
    <article
      className={styles.nodeInspectorEntry}
      data-detail-open={detailOpen || undefined}
      data-enabled={entry.enabled.next === null
        ? 'unknown'
        : entry.enabled.next ? 'true' : 'false'}
      data-state={unchanged ? 'unchanged' : 'changed'}
    >
      <div className={styles.nodeInspectorEntry__head}>
        <div className={styles.nodeInspectorEntry__identity}>
          <Badge className={styles.nodeInspectorEntry__kind} variant="outline">
            {entryKindLabels[entry.kind]}
          </Badge>
          <h4 title={entry.entryId}>{title}</h4>
        </div>
        <div className={styles.nodeInspectorEntry__headActions}>
          {switchAvailable ? (
            <Button
              aria-checked={entry.enabled.next === true}
              aria-label={`${title}开关`}
              className={styles.nodeInspectorEntry__switch}
              disabled={mutationDisabled}
              onClick={() => onSwitchToggle(entry.enabled.next !== true)}
              role="switch"
              size="xs"
              type="button"
              variant="outline"
            >
              <LocalPreviewStatusPoint
                className={styles.nodeInspectorEntry__statePoint}
                decorative
                label={enabledLabel(entry.enabled.next)}
                tone={enabledTone(entry.enabled.next)}
              />
              {enabledLabel(entry.enabled.next)}
            </Button>
          ) : (
            <Badge
              className={styles.nodeInspectorEntry__switchStatus}
              variant="outline"
            >
              <LocalPreviewStatusPoint
                className={styles.nodeInspectorEntry__statePoint}
                decorative
                label={enabledLabel(entry.enabled.next)}
                tone={enabledTone(entry.enabled.next)}
              />
              {enabledLabel(entry.enabled.next)}
            </Badge>
          )}
          {entry.canResetSwitchDefault ? (
            <Button
              aria-label={`恢复${title}默认开关`}
              disabled={mutationDisabled}
              onClick={onResetSwitchDefault}
              size="icon-xs"
              title="恢复默认开关"
              type="button"
              variant="ghost"
            >
              <RotateCcw />
            </Button>
          ) : null}
        </div>
      </div>

      <footer className={styles.nodeInspectorEntry__foot}>
        <dl className={styles.nodeInspectorEntry__facts}>
          {facts.map((fact) => (
            <div key={fact.label}>
              <dt className={fact.summary ? 'sr-only' : undefined}>{fact.label}</dt>
              <dd className={fact.summary ? styles.nodeInspectorEntry__summary : undefined}>
                {fact.value}
              </dd>
            </div>
          ))}
        </dl>
        {hasActions ? (
          <div className={styles.nodeInspectorEntry__actions}>
            {canRestoreOriginal ? (
              <Button
                disabled={mutationDisabled}
                onClick={onRestoreOriginal}
                size="xs"
                type="button"
                variant="ghost"
              >
                还原原版
              </Button>
            ) : null}
            {entry.content.detailAvailable ? (
              <Button
                aria-controls={detailOpen ? detailPanelId : undefined}
                aria-expanded={detailOpen}
                className={styles.nodeInspectorEntry__toggle}
                onClick={onToggleDetail}
                size="xs"
                type="button"
                variant="ghost"
              >
                <ChevronDown aria-hidden />
                查看内容变化
              </Button>
            ) : null}
          </div>
        ) : null}
      </footer>

      {detailOpen ? (
        <div
          className={styles.nodeInspectorEntry__expander}
          id={detailPanelId}
        >
          {detailPanel}
        </div>
      ) : null}
    </article>
  );
}
