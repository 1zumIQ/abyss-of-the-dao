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
          <dt>角色卡识别</dt>
          <dd>{workshopPreviewCardStatus(state)}</dd>
        </div>
        <div>
          <dt>Core 版本</dt>
          <dd>{card?.coreVersion ? `v${card.coreVersion}` : '待确认'}</dd>
        </div>
        {!compact ? (
          <div>
            <dt>可见范围</dt>
            <dd>{card ? '角色卡文件内' : '等待文件'}</dd>
          </div>
        ) : null}
      </dl>

      <dl className={styles.sessionStats} aria-label="本地预览统计">
        <div>
          <dt>已识别 package</dt>
          <dd>{state.installedReleases.length}</dd>
        </div>
        <div>
          <dt>准备中的调整</dt>
          <dd>{state.packageIntents.length}</dd>
        </div>
        <div>
          <dt>版本已锁定</dt>
          <dd>{state.locks}</dd>
        </div>
        <div>
          <dt>明确移除</dt>
          <dd>{state.exclusions}</dd>
        </div>
      </dl>

      {card && !compact ? (
        <section className={styles.entrySummary} aria-labelledby={`${headingId}-entries`}>
          <h3 id={`${headingId}-entries`}>内置条目匹配</h3>
          <dl>
            <div><dt>原样</dt><dd>{card.managedEntries.exact}</dd></div>
            <div><dt>已修改</dt><dd>{card.managedEntries.modified}</dd></div>
            <div><dt>匹配不唯一</dt><dd>{card.managedEntries.ambiguous}</dd></div>
            <div><dt>未匹配</dt><dd>{card.managedEntries.unmatched}</dd></div>
          </dl>
        </section>
      ) : null}

      <div className={styles.summaryActions}>
        {canRepair ? (
          <Button
            disabled={importing || state.readOnly || state.analysis.status === 'checking'}
            onClick={() => void actions.repair()}
            type="button"
          >
            尝试修复依赖
          </Button>
        ) : null}
        <Button
          disabled={importing || state.readOnly || state.undoDepth === 0}
          onClick={() => void actions.undo()}
          type="button"
          variant="outline"
        >
          撤销上次调整
        </Button>
        <span>{state.undoDepth > 0 ? `可撤销 ${state.undoDepth} 次` : '没有可撤销的调整'}</span>
      </div>
    </section>
  );
}
