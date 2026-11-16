'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/app/workshop/_lib/application-messages';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';
import { getLocalPreviewDiagnosticOverlayCopy } from '@daoyuan/previewer/ui/components/LocalPreviewDiagnosticOverlay';

import { Waypoints } from 'lucide-react';
import type { ReactNode } from 'react';

import { ConfigurationWorkbench } from '@daoyuan/previewer/ui/components/ConfigurationWorkbench';
import type { LocalPreviewGraphHeaderStat } from '@daoyuan/previewer/ui/components/LocalPreviewGraph';
import { localPreviewOverlayToneV1 } from '@daoyuan/previewer/view-model';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import { HelpHint } from '@daoyuan/ui/help-hint';

import styles from './local-preview-workspace.module.css';

export interface LocalPreviewDesktopWorkbenchProps {
  preview: WorkshopPreviewContextValue;
  busy: boolean;
  surface: 'file' | 'tavern';
  headerStats: readonly LocalPreviewGraphHeaderStat[];
  /** File picker or Tavern task, Auto-resolve, Undo and Reset, and Tavern's trailing action. */
  actions: ReactNode;
  /** File status or Tavern session line; auto-resolve feedback replaces it while shown. */
  setup: ReactNode;
  selectedNodeId: string | null;
  onSelectedNodeIdChange(nodeId: string | null): void;
}

/**
 * The desktop (>=64rem) workbench: a 56px command bar over the browse rail, the folded overview map and the
 * inspector. Below 64rem the page keeps its stacked layout until the phone redesign lands.
 */
export function LocalPreviewDesktopWorkbench({
  preview,
  busy,
  surface,
  headerStats,
  actions,
  setup,
  selectedNodeId,
  onSelectedNodeIdChange,
}: LocalPreviewDesktopWorkbenchProps) {
  const translateCopy = useTranslations(messages);
  const translateGraph = useTranslations(localPreviewGraphMessages);
  const translateWorkbench = useTranslations(configurationWorkbenchMessages);
  const { state } = preview;
  const { projection } = state;
  const verdict = getLocalPreviewDiagnosticOverlayCopy(projection.overlay, projection.graph.verdict, translateGraph);
  const hasCard = state.card !== null || projection.graph.nodes.length > 0;
  const mutationDisabled = busy || state.readOnly || state.analysis.status === 'checking';
  return (
    <ConfigurationWorkbench
      applyPackageContentAction={preview.actions.applyPackageContent}
      applySwitchAction={preview.actions.applyDirectSwitch}
      checking={busy || state.analysis.status === 'checking'}
      commandBar={({ openChecks }) => (
        <div className={styles.commandBar}>
          <div className={styles.commandBar__title}>
            <span aria-hidden="true" className={styles.commandBar__icon}><Waypoints /></span>
            <h1 id="local-preview-page-title">{translateCopy("localpreviewpageheader.configuration")}</h1>
            <HelpHint label={translateCopy("localpreviewpageheader.configuration")}>
              {translateCopy("localpreviewpageheader.selectACharacterCardToViewInstalledContentAnd")}</HelpHint>
          </div>
          <span aria-hidden="true" className={styles.commandBar__separator} />
          <div className={styles.commandBar__setup}>{setup}</div>
          <button
            aria-label={translateWorkbench('verdict.open', { title: verdict.title, description: verdict.description })}
            className={styles.commandBar__verdict}
            data-tone={localPreviewOverlayToneV1(projection.overlay, projection.graph.verdict)}
            onClick={openChecks}
            type="button"
          >
            <span aria-hidden="true" className={styles.verdictBar__dot} />
            <strong>{verdict.title}</strong>
            <span>{verdict.description}</span>
          </button>
          <div className={styles.commandBar__actions}>{actions}</div>
        </div>
      )}
      diff={projection.diff}
      graph={projection.graph}
      hasCard={hasCard}
      initialSelectedNodeId={selectedNodeId}
      loadEntryContentDetail={preview.localDetails.loadEntryContent}
      loadNodeDetail={preview.localDetails.loadNode}
      mutationDisabled={mutationDisabled}
      onResetAll={() => void preview.actions.resetChanges()}
      onSelectedNodeIdChange={onSelectedNodeIdChange}
      onUndo={() => void preview.actions.undo()}
      overlay={projection.overlay}
      revision={preview.revision}
      setPackageIntent={preview.actions.setPackageIntent}
      stats={headerStats}
      surface={surface}
      undoDepth={state.undoDepth}
    />
  );
}
