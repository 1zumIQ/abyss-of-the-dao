'use client';

import { DEFAULT_LOCALE, translate, type Locale, type MessageParameters } from '@daoyuan/i18n/core';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { localPreviewGraphMessages } from '@/modules/local-preview/ui/components/graph-messages';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import { ChevronDown, CircleAlert, TriangleAlert, X } from 'lucide-react';
import {
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  localPreviewDiagnosticCategoriesV1,
  localPreviewOverlayCopyStateV1,
  type LocalPreviewDiagnosticOverlayItemV1,
  type LocalPreviewDiagnosticOverlayViewModelV1,
  type LocalPreviewGraphNodeViewModelV1,
  type LocalPreviewGraphViewModelV1,
} from '@/modules/local-preview/view-model';

import {
  localPreviewDiagnosticCategoryMessageKeys,
  localPreviewDiagnosticDetailText,
  localPreviewDiagnosticItemMessageKeys,
} from './diagnostic-message-keys';
import { localPreviewResolutionExplanationText } from './resolution-explanation-text';
import { localPreviewNodeLabelText } from './node-label-text';

import styles from './local-preview-visuals.module.css';

type MessageTranslator = (key: keyof typeof localPreviewGraphMessages.en, params?: MessageParameters) => string;
const englishTranslation: MessageTranslator = (key, params) => translate(localPreviewGraphMessages, DEFAULT_LOCALE, key, params);

export interface LocalPreviewDiagnosticOverlayProps {
  overlay: LocalPreviewDiagnosticOverlayViewModelV1;
  verdict: LocalPreviewGraphViewModelV1['verdict'];
  nodes: readonly Pick<LocalPreviewGraphNodeViewModelV1, 'nodeId' | 'label'>[];
  className?: string;
  /**
   * `card` frames a standalone report; `inline` fits an existing task surface. `floating` opens the findings
   * as a popover above the dependency canvas, so fixed-height containers never grow or scroll.
   */
  variant?: 'card' | 'inline' | 'floating';
}

type DiagnosticState = LocalPreviewDiagnosticOverlayViewModelV1['state'];

export function getLocalPreviewDiagnosticOverlayCopy(
  overlay: LocalPreviewDiagnosticOverlayViewModelV1,
  verdict: LocalPreviewGraphViewModelV1['verdict'],
  t: MessageTranslator,
): Readonly<{ title: string; description: string }> {
  const state = localPreviewOverlayCopyStateV1(overlay, verdict);
  return {
    title: t(`overlay.${state}.title`, { count: overlay.items.length }),
    description: t(`overlay.${state}.description`),
  };
}

function stateLabel(state: DiagnosticState, t: MessageTranslator = englishTranslation): string {
  if (state === 'clear') return t("checks_passed");
  if (state === 'checking') return t("checking_522");
  if (state === 'no-verdict') return t("incomplete");
  if (state === 'warning') return t("checks_passed");
  if (state === 'conflict') return t("conflict");
  return t("action_required");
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
function shouldExpandByDefault(state: DiagnosticState, floating: boolean): boolean {
  // A floating report covers part of the canvas, so only findings that block the plan open it unasked.
  if (floating) return state === 'blocked' || state === 'conflict';
  return state === 'warning' || state === 'blocked' || state === 'conflict';
}

function diagnosticSubject(
  item: LocalPreviewDiagnosticOverlayItemV1,
  titleByNodeId: ReadonlyMap<string, string>,
  locale: Locale,
  t: MessageTranslator,
): string | null {
  const titles = [...new Set(item.nodeIds.flatMap((nodeId) => {
    const title = titleByNodeId.get(nodeId);
    return title ? [title] : [];
  }))];
  if (titles.length === 0) return null;
  const subjects = titles.slice(0, 2).join(locale === 'zh' ? '、' : ', ');
  const remaining = titles.length - 2;
  if (remaining <= 0) return subjects;
  return t(remaining === 1 ? 'diagnostic.additionalSubject' : 'diagnostic.additionalSubjects', {
    subjects,
    count: remaining,
  });
}

function DiagnosticFindings({
  items,
  locale,
  nodes,
  t,
}: Readonly<{
  items: readonly LocalPreviewDiagnosticOverlayItemV1[];
  locale: Locale;
  nodes: readonly Pick<LocalPreviewGraphNodeViewModelV1, 'nodeId' | 'label'>[];
  t: MessageTranslator;
}>) {
  const titleByNodeId = useMemo(
    () => new Map(nodes.map(({ nodeId, label }) => [nodeId, localPreviewNodeLabelText(label, t)] as const)),
    [nodes, t],
  );
  return (['blocked', 'warning'] as const).map((severity) => {
    const group = items.filter((item) => item.severity === severity);
    if (group.length === 0) return null;
    const groupTitle = severity === 'blocked' ? t("resolve_first") : t("notice");
    return (
      <section aria-label={groupTitle} className={styles.diagnosticOverlay__group} key={severity}>
        <h4 className={styles.diagnosticOverlay__groupTitle}>{groupTitle}</h4>
        <ul className={styles.diagnosticOverlay__items}>
          {group.map((item) => {
            const category = localPreviewDiagnosticCategoriesV1[item.code];
            const messageKeys = localPreviewDiagnosticItemMessageKeys(item);
            const subject = diagnosticSubject(item, titleByNodeId, locale, t);
            return (
              <li
                data-diagnostic-category={category}
                data-diagnostic-code={item.code}
                data-severity={item.severity}
                key={item.code}
              >
                <div className={styles.diagnosticOverlay__finding}>
                  <Badge
                    className={styles.diagnosticOverlay__category}
                    variant={item.severity === 'blocked' ? 'destructive' : 'outline'}
                  >
                    {t(localPreviewDiagnosticCategoryMessageKeys[category])}
                  </Badge>
                  <h5>{t(messageKeys.title)}</h5>
                  {subject ? (
                    <p className={styles.diagnosticOverlay__subject}>
                      {t('diagnostic.impact', { subjects: subject })}
                    </p>
                  ) : null}
                  {item.explanations.length > 0 ? (
                    <div className={styles.diagnosticOverlay__explanationBlock}>
                      <p>{t("these_requirements_cannot_be_satisfied_together")}</p>
                      <ul className={styles.diagnosticOverlay__explanations}>
                        {item.explanations.map((explanation, index) => (
                          <li key={index}>{localPreviewResolutionExplanationText(explanation, t)}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  <p className={styles.diagnosticOverlay__guidance}>{t(messageKeys.description)}</p>
                  {(item.details?.length ?? 0) > 0 ? (
                    <ul className={styles.diagnosticOverlay__explanations} aria-label={t("location_and_environment_details")}>
                      {item.details?.map((detail, index) => <li key={index}>{localPreviewDiagnosticDetailText(detail, t)}</li>)}
                    </ul>
                  ) : null}
                  {(item.omittedDetailCount ?? 0) > 0 ? (
                    <p>{t("another")} {item.omittedDetailCount} {t("location_or_environment_details_are_hidden")}</p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    );
  });
}

/** Keep one verdict summary visible, with expandable details only for findings. */
export function LocalPreviewDiagnosticOverlay({
  overlay,
  verdict,
  nodes,
  className,
  variant = 'card',
}: LocalPreviewDiagnosticOverlayProps) {
  const t = useTranslations(localPreviewGraphMessages);
  const { locale } = useLocale();
  const floating = variant === 'floating';
  const copy = getLocalPreviewDiagnosticOverlayCopy(overlay, verdict, t);
  const bodyId = `${useId()}--body`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  // The report covers part of the canvas, so its trigger keeps the most severe finding's tone between verdicts.
  const toggleTone = overlay.state === 'blocked'
    || overlay.state === 'conflict'
    || overlay.items.some((item) => item.severity === 'blocked')
    ? 'danger'
    : 'warning';
  const ToneIcon = toggleTone === 'danger' ? CircleAlert : TriangleAlert;
  const diagnosticCount = overlay.items.length;
  const [expanded, setExpanded] = useState(() =>
    shouldExpandByDefault(overlay.state, floating),
  );

  // Re-sync to the verdict default whenever the underlying state transitions
  // between the pass-through and action-required families. Within the same
  // family, the user's manual toggle wins.
  const [trackedState, setTrackedState] = useState<DiagnosticState>(
    overlay.state,
  );
  if (overlay.state !== trackedState) {
    setTrackedState(overlay.state);
    setExpanded(shouldExpandByDefault(overlay.state, floating));
  }

  const toggleLabel = t("value_value_notices", { value1: expanded ? t("collapse") : t("expand"), value2: diagnosticCount });
  const stateBadge = overlay.state !== 'clear' && overlay.state !== 'checking' ? (
    <Badge
      className={styles.diagnosticOverlay__badge}
      variant={stateBadgeVariant(overlay.state)}
    >
      {stateLabel(overlay.state, t)}
    </Badge>
  ) : null;

  if (floating) {
    // The surrounding chrome already states the verdict; the floating report exists only for findings.
    if (diagnosticCount === 0) return null;
    return (
      <section
        aria-live={overlay.ariaLive}
        className={cn(styles.diagnosticOverlay, className)}
        data-expanded={expanded || undefined}
        data-state={overlay.state}
        data-variant="floating"
        role="status"
      >
        <Button
          aria-controls={bodyId}
          aria-expanded={expanded}
          aria-label={toggleLabel}
          className={styles.diagnosticOverlay__trigger}
          data-tone={toggleTone}
          onClick={() => setExpanded((current) => !current)}
          ref={triggerRef}
          size="sm"
          type="button"
          variant="outline"
        >
          <ToneIcon aria-hidden="true" className={styles.diagnosticOverlay__triggerIcon} />
          <span>{toggleTone === 'danger' ? stateLabel(overlay.state, t) : t("notices")}</span>
          <span aria-hidden="true" className={styles.diagnosticOverlay__triggerCount}>{diagnosticCount}</span>
          <ChevronDown aria-hidden="true" className={styles.diagnosticOverlay__triggerChevron} />
        </Button>
        {expanded ? (
          <div className={styles.diagnosticOverlay__popover} data-tone={toggleTone} id={bodyId}>
            <div className={styles.diagnosticOverlay__head}>
              <ToneIcon aria-hidden="true" className={styles.diagnosticOverlay__headIcon} />
              <div className={styles.diagnosticOverlay__copy}>
                <h3 className={styles.diagnosticOverlay__title}>{copy.title}</h3>
                <p className={styles.diagnosticOverlay__description}>{copy.description}</p>
              </div>
              <Button
                aria-label={t("close_notices")}
                className={styles.diagnosticOverlay__close}
                onClick={() => {
                  setExpanded(false);
                  triggerRef.current?.focus({ preventScroll: true });
                }}
                size="icon-sm"
                title={t("close_notices")}
                type="button"
                variant="ghost"
              >
                <X aria-hidden="true" />
              </Button>
            </div>
            <div className={styles.diagnosticOverlay__findings}>
              <DiagnosticFindings items={overlay.items} locale={locale} nodes={nodes} t={t} />
            </div>
          </div>
        ) : null}
      </section>
    );
  }

  return (
    <section
      aria-live={overlay.ariaLive}
      className={cn(styles.diagnosticOverlay, className)}
      data-state={overlay.state}
      data-expanded={expanded || undefined}
      data-variant={variant}
      role="status"
    >
      <div className={styles.diagnosticOverlay__head}>
        {stateBadge}
        <div className={styles.diagnosticOverlay__copy}>
          <h3 className={styles.diagnosticOverlay__title}>{copy.title}</h3>
          {expanded || (diagnosticCount === 0 && overlay.state === 'no-verdict') ? (
            <p className={styles.diagnosticOverlay__description}>
              {copy.description}
            </p>
          ) : null}
        </div>
        {diagnosticCount > 0 ? (
          <Button
            aria-controls={bodyId}
            aria-expanded={expanded}
            aria-label={toggleLabel}
            className={styles.diagnosticOverlay__toggle}
            data-tone={toggleTone}
            onClick={() => setExpanded((current) => !current)}
            size="sm"
            type="button"
            variant="outline"
          >
            {expanded ? t("collapse") : t("expand")}
            <span aria-hidden="true" className={styles.diagnosticOverlay__triggerCount}>
              {diagnosticCount}
            </span>
            <ChevronDown aria-hidden="true" className={styles.diagnosticOverlay__triggerChevron} />
          </Button>
        ) : null}
      </div>

      {expanded && overlay.items.length > 0 ? (
        <div className={styles.diagnosticOverlay__findings} id={bodyId}>
          <DiagnosticFindings items={overlay.items} locale={locale} nodes={nodes} t={t} />
        </div>
      ) : null}
    </section>
  );
}
