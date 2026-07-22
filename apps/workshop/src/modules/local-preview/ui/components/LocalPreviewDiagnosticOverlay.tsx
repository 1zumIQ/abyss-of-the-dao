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
  if (state === 'no-verdict') return '尚未完成';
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
          <p className={styles.diagnosticOverlay__description}>{overlay.description}</p>
        </div>
      </div>

      {overlay.items.length > 0 ? (
        <ul className={styles.diagnosticOverlay__items}>
          {overlay.items.map((item) => (
            <li data-diagnostic-code={item.code} key={item.code}>
              <Badge variant={item.severity === 'blocked' ? 'destructive' : 'outline'}>
                {item.severity === 'blocked' ? '需处理' : '请确认'}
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
