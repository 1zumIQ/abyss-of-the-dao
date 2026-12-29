'use client';

import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { useMemo } from 'react';

import type { ConfigurationWorkbenchProps } from '@daoyuan/previewer/ui/components/ConfigurationWorkbench';
import { LocalPreviewCopyFailureButton } from '@daoyuan/previewer/workshop/session/WorkshopPreviewFailureNotices';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

import { useInjectionNotice } from './injection-notice';
import styles from './workshop-preview-panel.module.css';
import { previewMutationDisabled, workshopPreviewHeaderStats } from './presentation';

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
  | 'injectionReset'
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
  const { projection, card } = state;
  const t = useTranslations(configurationWorkbenchMessages);
  const graphT = useTranslations(localPreviewGraphMessages);
  const previewT = useTranslations(localPreviewMessages);
  const mutationDisabled = previewMutationDisabled(state, busy);
  const controls = card?.bundleControls;
  const notice = useInjectionNotice(state);
  const resets = card?.injection?.resets ?? [];
  const reset = resets.length > 0 && {
    text: t('injection.reset', { names: resets.map(({ title }) => title).join(graphT('graph.separator.comma')) }),
    action: (
      <Button disabled={mutationDisabled} key="injection-reset" onClick={() => void actions.restoreReplacementTargets(
        resets.map(({ target }) => target),
      )} size="sm" type="button" variant="outline">{t('injection.reset.restore')}</Button>
    ),
  };
  // The plan stands without these reads; what they leave out stays visible with the reason to copy.
  const missing = [
    ...(state.poolFallback === undefined ? [] : [{ text: t('pool.fallback'), code: 'optional-pool-unavailable', ...state.poolFallback }]),
    ...(card?.originalsUnavailable === undefined ? [] : [{ text: t('originals.unavailable'), code: 'card-originals-unavailable', ...card.originalsUnavailable }]),
  ];
  const { answer } = notice;
  const lines = [notice.live, ...notice.plan].filter((text) => text !== null);
  const poolNotice = (controls?.directDirectory || lines.length > 0 || reset || missing.length > 0) && (
    <div className={styles.injectionBar}>
      {controls?.directDirectory && <span role="alert">{t('bundle.direct')}</span>}
      {lines.map((text) => <span key={text} role="status">{text}</span>)}
      {missing.map(({ code, text }) => <span key={code} role="status">{text}</span>)}
      {missing.length > 0 && <LocalPreviewCopyFailureButton failure={missing.map(({ text: _text, ...failure }) => failure)} />}
      {answer && (
        <Button disabled={mutationDisabled} onClick={() => void actions.setPackageIntent(
          WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId, { operation: answer },
        )} size="sm" type="button" variant="outline">
          {t(answer === 'add-unlocked' ? 'injection.add' : controls ? 'injection.decline' : 'pool.decline')}
        </Button>
      )}
      {reset && <><span role="status">{reset.text}</span>{reset.action}</>}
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
    injectionReset: reset || undefined,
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
