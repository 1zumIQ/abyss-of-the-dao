'use client';

import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { useMemo } from 'react';

import type { ConfigurationWorkbenchProps } from '@daoyuan/previewer/ui/components/ConfigurationWorkbench';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

import { PreinstalledBundles } from './PreinstalledBundles';
import styles from './workshop-preview-panel.module.css';
import type { WorkshopPreviewHeaderStat } from './presentation';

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
  | 'applyPackageContentAction'
  | 'applySwitchAction'
  | 'checking'
  | 'diff'
  | 'graph'
  | 'hasCard'
  | 'loadEntryContentDetail'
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
  { busy, headerStats }: Readonly<{ busy: boolean; headerStats: readonly WorkshopPreviewHeaderStat[] }>,
): ConfigurationSessionProps {
  const { state, actions, localDetails, revision } = preview;
  const { projection, card, poolPlan } = state;
  const t = useTranslations(configurationWorkbenchMessages);
  const mutationDisabled = busy || state.readOnly || state.analysis.status === 'checking';
  const controls = card?.bundleControls;
  const notice = injectionNotice(state);
  const converting = projection.graph.nodes.some(node =>
    node.ownerId === WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId && node.change === 'version-changed');
  const poolNotice = (controls || notice) && (
    <div className={styles.injectionBar}>
      {controls && <PreinstalledBundles controls={controls} actions={actions} disabled={mutationDisabled} />}
      {converting && <span role="status">{t('injection.convert')}</span>}
      {controls?.directDirectory && <span role="alert">{t('bundle.direct')}</span>}
      {notice && <span role="status">{t(notice)}</span>}
      {poolPlan === 'suggested' && (
        <Button disabled={mutationDisabled} onClick={() => void actions.setPackageIntent(
          WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId, { operation: 'remove' },
        )} size="sm" type="button" variant="outline">{t(controls ? 'injection.decline' : 'pool.decline')}</Button>
      )}
    </div>
  );

  // The card and core read as empty until they are known, like the counts at zero.
  const stats = useMemo(() => headerStats.map((stat) => ({
    ...stat,
    empty: stat.emphasis === 'identity'
      ? card === null || (stat.id === 'core' && !card.coreVersion)
      : stat.value === '0',
  })), [card, headerStats]);
  return {
    applyPackageContentAction: actions.applyPackageContent,
    applySwitchAction: actions.applyDirectSwitch,
    checking: busy || state.analysis.status === 'checking',
    diff: projection.diff,
    graph: projection.graph,
    hasCard: hasPreviewCard(state),
    loadEntryContentDetail: localDetails.loadEntryContent,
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
