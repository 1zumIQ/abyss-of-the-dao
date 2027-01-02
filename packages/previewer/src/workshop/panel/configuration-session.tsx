'use client';

import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { useTranslations } from '@daoyuan/i18n/react';
import { useMemo } from 'react';

import type { ConfigurationWorkbenchProps } from '@daoyuan/previewer/ui/components/ConfigurationWorkbench';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

import { previewMutationDisabled, workshopPreviewHeaderStats } from './presentation';
import { PlannedInjection, useFindingActions } from './session-findings';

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
  | 'findingActions'
  | 'graph'
  | 'hasCard'
  | 'injectionReset'
  | 'entryContent'
  | 'loadNodeDetail'
  | 'mutationDisabled'
  | 'onResetAll'
  | 'onUndo'
  | 'overlay'
  | 'plannedEffects'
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
  const findingActions = useFindingActions(preview, mutationDisabled);
  const resets = card?.injection?.resets ?? [];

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
    findingActions,
    graph: projection.graph,
    hasCard: hasPreviewCard(state),
    injectionReset: resets.length ? {
      text: t('injection.reset', { names: resets.map(({ title }) => title).join(graphT('graph.separator.comma')) }),
      targets: resets.map(({ target }) => target),
    } : undefined,
    entryContent: localDetails,
    loadNodeDetail: localDetails.loadNode,
    mutationDisabled,
    onResetAll: () => void actions.resetChanges(),
    onUndo: () => void actions.undo(),
    overlay: projection.overlay,
    plannedEffects: <PlannedInjection disabled={mutationDisabled} preview={preview} />,
    restoreReplacementTargets: actions.restoreReplacementTargets,
    revision,
    setPackageIntent: actions.setPackageIntent,
    stats,
    undoDepth: state.undoDepth,
  };
}
