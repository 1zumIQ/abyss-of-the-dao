'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { useId } from 'react';

import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';

import {
  workshopPreviewCardStatus,
  workshopPreviewSessionStatus,
} from './presentation';
import styles from './workshop-preview-panel.module.css';

export interface WorkshopPreviewSummaryProps {
  importing: boolean;
  preview: WorkshopPreviewContextValue;
  compact?: boolean;
}

export function WorkshopPreviewSummary({
  importing,
  preview,
  compact = false,
}: WorkshopPreviewSummaryProps) {
  const headingId = useId();
  const { actions, state } = preview;
  const status = workshopPreviewSessionStatus(state);
  const card = state.card;
  const stableVerdict = state.projection.graph.verdict;
  const canRepair = card?.status === 'exact' && (
    stableVerdict.status === 'verdict'
      ? stableVerdict.verdict === 'invalid'
      : stableVerdict.reason === 'resolution-incomplete'
        || stableVerdict.reason === 'closure-incomplete'
  );

  return (
    <section
      aria-labelledby={headingId}
      className={styles.summaryPanel}
      data-compact={compact || undefined}
    >
      <div className={styles.componentHead}>
        <div>
          <h2 id={headingId}>当前预览</h2>
          <p>{status.detail}</p>
        </div>
        <Badge variant="outline">{status.label}</Badge>
      </div>

      <dl className={styles.cardFacts}>
        <div>
          <dt>角色卡</dt>
          <dd>{workshopPreviewCardStatus(state)}</dd>
        </div>
        <div>
          <dt>角色卡版本</dt>
          <dd>{card?.coreVersion ? `v${card.coreVersion}` : '待确认'}</dd>
        </div>
      </dl>

      <dl className={styles.sessionStats} aria-label="本地预览统计">
        <div>
          <dt>已安装扩展</dt>
          <dd>{state.installedReleases.length}</dd>
        </div>
        <div>
          <dt>待应用调整</dt>
          <dd>{state.packageIntents.length}</dd>
        </div>
        <div>
          <dt>锁定版本</dt>
          <dd>{state.locks}</dd>
        </div>
        <div>
          <dt>待移除</dt>
          <dd>{state.exclusions}</dd>
        </div>
      </dl>

      {card && !compact ? (
        <section className={styles.entrySummary} aria-labelledby={`${headingId}-entries`}>
          <h3 id={`${headingId}-entries`}>内置内容</h3>
          <dl>
            <div><dt>未修改</dt><dd>{card.managedEntries.exact}</dd></div>
            <div><dt>已修改</dt><dd>{card.managedEntries.modified}</dd></div>
            <div><dt>无法确定</dt><dd>{card.managedEntries.ambiguous}</dd></div>
            <div><dt>未找到</dt><dd>{card.managedEntries.unmatched}</dd></div>
          </dl>
        </section>
      ) : null}

      {canRepair || state.undoDepth > 0 ? (
        <div className={styles.summaryActions}>
          {canRepair ? (
            <Button
              disabled={importing || state.readOnly || state.analysis.status === 'checking'}
              onClick={() => void actions.repair()}
              type="button"
            >
              尝试自动处理
            </Button>
          ) : null}
          {state.undoDepth > 0 ? (
            <>
              <Button
                disabled={importing || state.readOnly}
                onClick={() => void actions.undo()}
                type="button"
                variant="outline"
              >
                撤销调整
              </Button>
              <span>还可撤销 {state.undoDepth} 次</span>
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
