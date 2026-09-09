'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import {
  useId,
  useMemo,
  useState,
} from 'react';

import {
  localPreviewDiagnosticCategoryLabelsV1,
  localPreviewDiagnosticPresentationV1,
  type LocalPreviewDiagnosticOverlayItemV1,
  type LocalPreviewDiagnosticOverlayViewModelV1,
  type LocalPreviewGraphNodeViewModelV1,
} from '@/modules/local-preview/ui/view-model';

import styles from './local-preview-visuals.module.css';

export interface LocalPreviewDiagnosticOverlayProps {
  overlay: LocalPreviewDiagnosticOverlayViewModelV1;
  nodes: readonly Pick<LocalPreviewGraphNodeViewModelV1, 'nodeId' | 'title'>[];
  className?: string;
}

type DiagnosticState = LocalPreviewDiagnosticOverlayViewModelV1['state'];

function stateLabel(state: DiagnosticState): string {
  if (state === 'clear') return '检查通过';
  if (state === 'checking') return '检查中';
  if (state === 'no-verdict') return '尚未完成';
  if (state === 'warning') return '检查通过';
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
 * needs attention expands so the supporting guidance is visible immediately.
 */
function shouldExpandByDefault(state: DiagnosticState): boolean {
  return state === 'warning' || state === 'blocked' || state === 'conflict';
}

type DiagnosticToggleTone = 'neutral' | 'warning' | 'danger';

function diagnosticToggleTone(
  overlay: LocalPreviewDiagnosticOverlayViewModelV1,
): DiagnosticToggleTone {
  if (
    overlay.state === 'blocked'
    || overlay.state === 'conflict'
    || overlay.items.some((item) => item.severity === 'blocked')
  ) {
    return 'danger';
  }
  if (overlay.state === 'warning' || overlay.items.length > 0) return 'warning';
  return 'neutral';
}

function diagnosticSubject(
  item: LocalPreviewDiagnosticOverlayItemV1,
  titleByNodeId: ReadonlyMap<string, string>,
): string | null {
  const titles = [...new Set(item.nodeIds.flatMap((nodeId) => {
    const title = titleByNodeId.get(nodeId);
    return title ? [title] : [];
  }))];
  if (titles.length === 0) return null;
  if (titles.length <= 2) return titles.join('、');
  return `${titles.slice(0, 2).join('、')}等 ${titles.length} 项内容`;
}

/**
 * Diagnostic verdict card.
 *
 * The summary line (state badge + verdict title) stays visible so AT users and
 * sighted readers always see the verdict, and `aria-live` keeps mirroring the
 * view-model verdict so verdict flips are still announced regardless of the
 * collapse state. The supporting description and the result item list
 * live behind a toggle so an uneventfully "clear" verdict does not occupy
 * screen real estate, while action-required verdicts
 * (`warning`/`blocked`/`conflict`) present their full content by default and
 * let the user fold it back up once they have acknowledged it.
 */
export function LocalPreviewDiagnosticOverlay({
  overlay,
  nodes,
  className,
}: LocalPreviewDiagnosticOverlayProps) {
  const bodyId = `${useId()}--body`;
  const toggleTone = diagnosticToggleTone(overlay);
  const diagnosticCount = overlay.items.length;
  const titleByNodeId = useMemo(
    () => new Map(nodes.map(({ nodeId, title }) => [nodeId, title] as const)),
    [nodes],
  );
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
          aria-label={diagnosticCount > 0
            ? `${expanded ? '收起' : '展开'}，${diagnosticCount} 项提示`
            : undefined}
          className={styles.diagnosticOverlay__toggle}
          data-tone={toggleTone}
          onClick={() => setExpanded((current) => !current)}
          size="sm"
          type="button"
          variant={toggleTone === 'danger' ? 'destructive' : 'outline'}
        >
          {expanded ? '收起' : '展开'}
          {diagnosticCount > 0 ? (
            <Badge
              aria-hidden="true"
              className={styles.diagnosticOverlay__toggleCount}
              variant={toggleTone === 'danger' ? 'destructive' : 'secondary'}
            >
              {diagnosticCount}
            </Badge>
          ) : null}
        </Button>
      </div>

      {expanded && overlay.items.length > 0 ? (
        <div id={bodyId}>
          {(['blocked', 'warning'] as const).map((severity) => {
            const items = overlay.items.filter((item) => item.severity === severity);
            if (items.length === 0) return null;
            const groupTitle = severity === 'blocked' ? '需要先处理' : '提醒（不单独阻断）';
            return (
              <section aria-label={groupTitle} key={severity}>
                <h4 className={styles.diagnosticOverlay__groupTitle}>{groupTitle}</h4>
                <ul className={styles.diagnosticOverlay__items}>
                  {items.map((item) => {
                    const presentation = localPreviewDiagnosticPresentationV1[item.code];
                    const subject = diagnosticSubject(item, titleByNodeId);
                    return (
                      <li
                        data-diagnostic-category={presentation.category}
                        data-diagnostic-code={item.code}
                        key={item.code}
                      >
                        <Badge
                          variant={item.severity === 'blocked' ? 'destructive' : 'outline'}
                        >
                          {localPreviewDiagnosticCategoryLabelsV1[presentation.category]}
                        </Badge>
                        <div>
                          <h5>{item.title}</h5>
                          {subject ? (
                            <p className={styles.diagnosticOverlay__subject}>
                              影响：{subject}
                            </p>
                          ) : null}
                          {item.explanations.length > 0 ? (
                            <div className={styles.diagnosticOverlay__explanationBlock}>
                              <p>以下条件无法同时满足：</p>
                              <ul className={styles.diagnosticOverlay__explanations}>
                                {item.explanations.map((explanation) => (
                                  <li key={explanation}>{explanation}</li>
                                ))}
                              </ul>
                            </div>
                          ) : null}
                          <p>{item.description}</p>
                          {(item.details?.length ?? 0) > 0 ? (
                            <ul className={styles.diagnosticOverlay__explanations} aria-label="定位与环境信息">
                              {item.details?.map((detail, index) => <li key={index}>{detail}</li>)}
                            </ul>
                          ) : null}
                          {(item.omittedDetailCount ?? 0) > 0 ? (
                            <p>另有 {item.omittedDetailCount} 条定位或环境信息未显示。</p>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
