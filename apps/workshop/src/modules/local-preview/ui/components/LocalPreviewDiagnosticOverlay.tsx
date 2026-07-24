'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import {
  useId,
  useState,
} from 'react';

import type { LocalPreviewDiagnosticOverlayViewModelV1 } from '@/modules/local-preview/ui/view-model';

import styles from './local-preview-visuals.module.css';

export interface LocalPreviewDiagnosticOverlayProps {
  overlay: LocalPreviewDiagnosticOverlayViewModelV1;
  className?: string;
}

type DiagnosticState = LocalPreviewDiagnosticOverlayViewModelV1['state'];

function stateLabel(state: DiagnosticState): string {
  if (state === 'clear') return '检查通过';
  if (state === 'checking') return '检查中';
  if (state === 'no-verdict') return '尚未完成';
  if (state === 'warning') return '需要确认';
  if (state === 'conflict') return '冲突';
  return '需要处理';
}

function stateBadgeVariant(
  state: DiagnosticState,
): 'secondary' | 'outline' | 'destructive' {
  if (state === 'blocked' || state === 'conflict') return 'destructive';
  return state === 'clear' ? 'secondary' : 'outline';
}

/**
 * Whether the overlay should be expanded by default for a given state.
 *
 * Pass-through states (clear / checking / no-verdict) carry nothing
 * actionable, so the card collapses to its one-line summary. Anything that
 * needs a verdict expands so the call to action is visible immediately.
 */
function shouldExpandByDefault(state: DiagnosticState): boolean {
  return state === 'warning' || state === 'blocked' || state === 'conflict';
}

/**
 * Diagnostic verdict card.
 *
 * The summary line (state badge + verdict title) stays visible so AT users and
 * sighted readers always see the verdict, and `aria-live` keeps mirroring the
 * view-model verdict so verdict flips are still announced regardless of the
 * collapse state. The supporting description and the per-conflict item list
 * live behind a toggle so an uneventfully "clear" verdict does not occupy
 * screen real estate, while action-required verdicts
 * (`warning`/`blocked`/`conflict`) present their full content by default and
 * let the user fold it back up once they have acknowledged it.
 */
export function LocalPreviewDiagnosticOverlay({
  overlay,
  className,
}: LocalPreviewDiagnosticOverlayProps) {
  const bodyId = `${useId()}--body`;
  const [expanded, setExpanded] = useState(() =>
    shouldExpandByDefault(overlay.state),
  );

  // Re-sync to the verdict default whenever the underlying state transitions
  // between the pass-through and action-required families. Within the same
  // family, the user's manual toggle wins.
  const [trackedState, setTrackedState] = useState<DiagnosticState>(
    overlay.state,
  );
  if (overlay.state !== trackedState) {
    setTrackedState(overlay.state);
    setExpanded(shouldExpandByDefault(overlay.state));
  }

  return (
    <section
      aria-live={overlay.ariaLive}
      className={cn(styles.diagnosticOverlay, className)}
      data-state={overlay.state}
      data-expanded={expanded || undefined}
      role="status"
    >
      <div className={styles.diagnosticOverlay__head}>
        <Badge
          className={styles.diagnosticOverlay__badge}
          variant={stateBadgeVariant(overlay.state)}
        >
          {stateLabel(overlay.state)}
        </Badge>
        <div className={styles.diagnosticOverlay__copy}>
          <h3 className={styles.diagnosticOverlay__title}>{overlay.title}</h3>
          {expanded ? (
            <p className={styles.diagnosticOverlay__description}>
              {overlay.description}
            </p>
          ) : null}
        </div>
        <Button
          aria-controls={bodyId}
          aria-expanded={expanded}
          className={styles.diagnosticOverlay__toggle}
          onClick={() => setExpanded((current) => !current)}
          size="sm"
          type="button"
          variant="outline"
        >
          {expanded ? '收起' : '展开'}
        </Button>
      </div>

      {expanded && overlay.items.length > 0 ? (
        <ul className={styles.diagnosticOverlay__items} id={bodyId}>
          {overlay.items.map((item) => (
            <li data-diagnostic-code={item.code} key={item.code}>
              <Badge
                variant={item.severity === 'blocked' ? 'destructive' : 'outline'}
              >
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