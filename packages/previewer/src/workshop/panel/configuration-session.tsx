'use client';

import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { useMemo } from 'react';

import type { ConfigurationWorkbenchProps } from '@daoyuan/previewer/ui/components/ConfigurationWorkbench';
import { LocalPreviewCopyFailureButton } from '@daoyuan/previewer/workshop/session/WorkshopPreviewFailureNotices';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

import styles from './workshop-preview-panel.module.css';
import { previewMutationDisabled, workshopPreviewHeaderStats } from './presentation';

export function injectionNotice({ card, poolPlan }: WorkshopPreviewContextValue['state']) {
  if (!poolPlan) return undefined;
  if (!card?.bundleControls) return `pool.${poolPlan}` as const;
  return card.bundleControls.directoryChanged
    ? `injection.${poolPlan}` as const
    : `injection.rosters.${poolPlan}` as const;
}

/** What the session hands every configuration workbench, on the page and in the directory's Preview dock. */
type ConfigurationSessionProps = Pick<
  ConfigurationWorkbenchProps,
  | 'analysis'
  | 'applyPackageContentAction'
  | 'applySwitchAction'
  | 'baseline'
  | 'bundles'
  | 'checking'
  | 'diff'
  | 'graph'
  | 'hasCard'
  | 'entryContent'
  | 'loadNodeDetail'
  | 'mutationDisabled'
  | 'onResetAll'
  | 'onUndo'
  | 'overlay'
  | 'poolNotice'
  | 'restoreReplacementTargets'
  | 'revision'
  | 'setPackageIntent'
  | 'stats'
  | 'undoDepth'
>;

/** A card is read once the session knows it or its graph has items; the dock's verdict and workbench agree on it. */
export function hasPreviewCard({ card, projection }: WorkshopPreviewContextValue['state']): boolean {
  return card !== null || projection.graph.nodes.length > 0;
}

/**
 * The configuration workbench bound to a Workshop preview session: its graph, details, adjustments and the stat
 * line, so the page and the dock draw one workbench from the same state.
 */
export function useConfigurationSession(
  preview: WorkshopPreviewContextValue,
  { busy }: Readonly<{ busy: boolean }>,
): ConfigurationSessionProps {
  const { state, actions, localDetails, revision } = preview;
  const { projection, card, poolPlan } = state;
  const t = useTranslations(configurationWorkbenchMessages);
  const previewT = useTranslations(localPreviewMessages);
  const mutationDisabled = previewMutationDisabled(state, busy);
  const controls = card?.bundleControls;
  const notice = injectionNotice(state);
  // The plan stands without these reads; what they leave out stays visible with the reason to copy.
  const missing = [
    ...(state.poolFallback === undefined ? [] : [{ text: t('pool.fallback'), code: 'optional-pool-unavailable', ...state.poolFallback }]),
    ...(card?.originalsUnavailable === undefined ? [] : [{ text: t('originals.unavailable'), code: 'card-originals-unavailable', ...card.originalsUnavailable }]),
  ];
  const poolNotice = (controls?.directDirectory || notice || missing.length > 0) && (
    <div className={styles.injectionBar}>
      {controls?.directDirectory && <span role="alert">{t('bundle.direct')}</span>}
      {notice && <span role="status">{t(notice)}</span>}
      {missing.map(({ code, text }) => <span key={code} role="status">{text}</span>)}
      {missing.length > 0 && <LocalPreviewCopyFailureButton failure={missing.map(({ text: _text, ...failure }) => failure)} />}
      {poolPlan === 'suggested' && (
        <Button disabled={mutationDisabled} onClick={() => void actions.setPackageIntent(
          WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId, { operation: 'remove' },
        )} size="sm" type="button" variant="outline">{t(controls ? 'injection.decline' : 'pool.decline')}</Button>
      )}
    </div>
  );

  const { packages, diff } = projection;
  const stats = useMemo(
    () => workshopPreviewHeaderStats(card, packages, diff.summary.changedNodes, previewT),
    [card, diff.summary.changedNodes, packages, previewT],
  );
  return {
    analysis: state.analysis,
    applyPackageContentAction: actions.applyPackageContent,
    applySwitchAction: actions.applyDirectSwitch,
    baseline: state.baseline,
    bundles: controls?.bundles,
    checking: busy || state.analysis.status === 'checking',
    diff,
    graph: projection.graph,
    hasCard: hasPreviewCard(state),
    entryContent: localDetails,
    loadNodeDetail: localDetails.loadNode,
    mutationDisabled,
    onResetAll: () => void actions.resetChanges(),
    onUndo: () => void actions.undo(),
    overlay: projection.overlay,
    poolNotice,
    restoreReplacementTargets: actions.restoreReplacementTargets,
    revision,
    setPackageIntent: actions.setPackageIntent,
    stats,
    undoDepth: state.undoDepth,
  };
}
