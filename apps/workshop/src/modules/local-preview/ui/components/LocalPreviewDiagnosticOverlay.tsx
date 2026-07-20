import { Badge } from '@daoyuan/ui/badge';
import { cn } from '@daoyuan/ui/cn';

import type { LocalPreviewDiagnosticOverlayViewModelV1 } from '@/modules/local-preview/ui/view-model';

import styles from './local-preview-visuals.module.css';

export interface LocalPreviewDiagnosticOverlayProps {
  overlay: LocalPreviewDiagnosticOverlayViewModelV1;
  className?: string;
}

function stateLabel(state: LocalPreviewDiagnosticOverlayViewModelV1['state']): string {
  if (state === 'clear') return '检查通过';
  if (state === 'checking') return '检查中';
  if (state === 'no-verdict') return '尚无结论';
  if (state === 'warning') return '需要确认';
  if (state === 'conflict') return '冲突';
  return '需要处理';
}

function stateBadgeVariant(
  state: LocalPreviewDiagnosticOverlayViewModelV1['state'],
): 'secondary' | 'outline' | 'destructive' {
  if (state === 'blocked' || state === 'conflict') return 'destructive';
  return state === 'clear' ? 'secondary' : 'outline';
}

function description(
  overlay: LocalPreviewDiagnosticOverlayViewModelV1,
): string {
  if (overlay.state === 'conflict' && overlay.minimumConflict?.explicit === false) {
    return '图中标出当前发现的冲突关系；尚未取得可收窄的最小冲突证明。';
  }
  return overlay.description;
}

export function LocalPreviewDiagnosticOverlay({
  overlay,
  className,
}: LocalPreviewDiagnosticOverlayProps) {
  return (
    <section
      aria-atomic="true"
      aria-live={overlay.ariaLive}
      className={cn(styles.diagnosticOverlay, className)}
      data-state={overlay.state}
      role="status"
    >
      <div className={styles.diagnosticOverlay__head}>
        <Badge variant={stateBadgeVariant(overlay.state)}>
          {stateLabel(overlay.state)}
        </Badge>
        <div className={styles.diagnosticOverlay__copy}>
          <h3 className={styles.diagnosticOverlay__title}>{overlay.title}</h3>
          <p className={styles.diagnosticOverlay__description}>{description(overlay)}</p>
        </div>
      </div>

      {overlay.state === 'conflict' && overlay.minimumConflict ? (
        <p className={styles.diagnosticOverlay__scope}>
          {overlay.minimumConflict.explicit ? '已证明的最小冲突范围' : '当前冲突范围'}：
          {overlay.minimumConflict.nodeIds.length} 个节点，
          {overlay.minimumConflict.edgeIds.length} 条可见关系，
          {overlay.minimumConflict.unresolvedRelationIds.length} 条待确认关系
        </p>
      ) : null}

      {overlay.items.length > 0 ? (
        <ul className={styles.diagnosticOverlay__items}>
          {overlay.items.map((item) => (
            <li data-diagnostic-code={item.code} key={item.code}>
              <Badge variant={item.severity === 'blocked' ? 'destructive' : 'outline'}>
                {item.severity === 'blocked' ? '阻断' : '提醒'}
              </Badge>
              <div>
                <h4>{item.title}</h4>
                <p>{item.description}</p>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
