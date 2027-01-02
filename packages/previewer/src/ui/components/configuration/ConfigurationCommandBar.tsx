'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';

import { Waypoints } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';

import {
  type ConfigurationSurface,
  configurationChecksSummary,
  type LocalPreviewAnalysis,
  type LocalPreviewDiagnosticOverlayViewModelV1,
  type LocalPreviewGraphViewModelV1,
  type LocalPreviewUnifiedDiffViewModelV1,
} from '@daoyuan/previewer/view-model';
import { localPreviewOverlayToneV1, type LocalPreviewOverlayToneV1 } from '@daoyuan/previewer/view-model/overlay-summary';

import { getLocalPreviewDiagnosticOverlayCopy } from '../diagnostic-copy';
import styles from './configuration-command-bar.module.css';

/** What the verdict pill says: the page state, its counts and its tone. */
export type ConfigurationVerdict = Readonly<{ title: string; description: string; tone: LocalPreviewOverlayToneV1 }>;

/**
 * The verdict as the command bar words it. A conflict reads as what to resolve and how many adjustments wait;
 * before a card it says what starts the checks, in the surface's own words.
 */
export function useConfigurationVerdict({
  analysis,
  graph,
  overlay,
  diff,
  hasCard,
  surface,
}: Readonly<{
  analysis: LocalPreviewAnalysis;
  graph: LocalPreviewGraphViewModelV1;
  overlay: LocalPreviewDiagnosticOverlayViewModelV1;
  diff: LocalPreviewUnifiedDiffViewModelV1;
  hasCard: boolean;
  surface: ConfigurationSurface;
}>): ConfigurationVerdict {
  const t = useTranslations(configurationWorkbenchMessages);
  const graphT = useTranslations(localPreviewGraphMessages);
  const changed = diff.summary.changedNodes;
  return useMemo(() => {
    if (!hasCard) {
      return {
        title: t(surface === 'tavern' ? 'verdict.characterNotRead' : 'map.empty.title'),
        description: t(surface === 'tavern' ? 'verdict.noCharacter' : 'verdict.noCard'),
        tone: 'neutral',
      };
    }
    const copy = getLocalPreviewDiagnosticOverlayCopy(overlay, analysis, graphT);
    const tone = localPreviewOverlayToneV1(overlay, analysis);
    const toResolve = configurationChecksSummary(graph, overlay).toResolve;
    if (tone === 'danger' && toResolve > 0) {
      const description = [
        t('verdict.toResolve', { count: toResolve }),
        changed > 0 ? t(changed === 1 ? 'verdict.adjustmentsOne' : 'verdict.adjustments', { count: changed }) : null,
      ].filter(Boolean).join(' · ');
      return { title: copy.title, description, tone };
    }
    return { ...copy, tone };
  }, [analysis, changed, graph, graphT, hasCard, overlay, surface, t]);
}

/** The verdict pill: a tone dot, the state and its counts. It opens Checks. */
export function ConfigurationVerdictButton({
  verdict,
  onOpenChecks,
}: Readonly<{ verdict: ConfigurationVerdict; onOpenChecks(): void }>) {
  const t = useTranslations(configurationWorkbenchMessages);
  return (
    <button
      aria-label={t('verdict.open', { title: verdict.title, description: verdict.description })}
      className={styles.commandBar__verdict}
      data-tone={verdict.tone}
      onClick={onOpenChecks}
      type="button"
    >
      <span aria-hidden="true" className={styles.commandBar__dot} />
      <strong>{verdict.title}</strong>
      <span>{verdict.description}</span>
    </button>
  );
}

/**
 * The bar's adjustment actions, each the board's 34px pill with Undo's count as a gold badge, then the page task
 * after a rule. The task's busy steps keep their place and width.
 */
export function ConfigurationCommandActions({ actions, task }: Readonly<{ actions: ReactNode; task?: ReactNode }>) {
  return (
    <div className={styles.commandBar__actions}>
      {actions}
      {task ? <div className={styles.commandBar__task}>{task}</div> : null}
    </div>
  );
}

interface ConfigurationCommandBarProps {
  /** The page title and its help, as the page's one h1. */
  heading: ReactNode;
  /** File status, or the Tavern session line; auto-resolve feedback replaces it while shown. */
  setup: ReactNode;
  verdict: ConfigurationVerdict;
  onOpenChecks(): void;
  /** Auto-resolve, Undo and Reset all. */
  actions: ReactNode;
  /** The page task: the file picker, or Tavern's read and save steps. */
  task: ReactNode;
}

/**
 * The command bar over the workbench: title, file or Tavern line, the verdict that opens Checks, the
 * adjustment actions and, after a rule, the page task.
 */
export function ConfigurationCommandBar({ heading, setup, verdict, onOpenChecks, actions, task }: ConfigurationCommandBarProps) {
  return (
    <div className={styles.commandBar}>
      <div className={styles.commandBar__title}>
        <span aria-hidden="true" className={styles.commandBar__icon}><Waypoints /></span>
        {heading}
      </div>
      <span aria-hidden="true" className={styles.commandBar__separator} />
      <div className={styles.commandBar__setup}>{setup}</div>
      <ConfigurationVerdictButton onOpenChecks={onOpenChecks} verdict={verdict} />
      <ConfigurationCommandActions actions={actions} task={task} />
    </div>
  );
}
