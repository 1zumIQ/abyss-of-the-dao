'use client';

import { useMemo } from 'react';

import type { ConfigurationWorkbenchProps } from '@daoyuan/previewer/ui/components/ConfigurationWorkbench';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

import type { WorkshopPreviewHeaderStat } from './presentation';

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
  const { projection, card } = state;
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
    mutationDisabled: busy || state.readOnly || state.analysis.status === 'checking',
    onResetAll: () => void actions.resetChanges(),
    onUndo: () => void actions.undo(),
    overlay: projection.overlay,
    restoreReplacementTargets: actions.restoreReplacementTargets,
    revision,
    setPackageIntent: actions.setPackageIntent,
    stats,
    undoDepth: state.undoDepth,
  };
}
