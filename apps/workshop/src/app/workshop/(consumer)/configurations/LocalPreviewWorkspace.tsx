'use client';

import { LocalPreviewUnifiedDiff } from '@/modules/local-preview/ui/components';
import {
  useEphemeralWorkshopPreviewFile,
  WorkshopPreviewFilePicker,
  WorkshopPreviewGraphExplorer,
  WorkshopPreviewNotice,
  WorkshopTavernSnapshotPicker,
  type EphemeralWorkshopPreviewFileSelection,
} from '@/modules/local-preview/ui/panel';
import {
  useWorkshopPreview,
  type WorkshopPreviewContextValue,
} from '@/modules/local-preview/ui/session';
import {
  useWorkshopEmbedMode,
  type WorkshopEmbedMode,
} from '@/modules/shell/ui';

import styles from './local-preview-workspace.module.css';

/**
 * The Tavern iframe ("embed") flows snapshot capture through the bridge,
 * while the independent Workshop deployment must accept a local JSON file.
 *
 * Both pickers target the same shared Worker session, so showing both is
 * redundant — and inside a Tavern iframe the manual JSON file picker is a
 * dead path because the user already has the role loaded by Tavern. Render
 * the one path that actually works for the deployment surface.
 */
export function LocalPreviewWorkspaceCardPicker({
  mode,
  preview,
  selection,
}: Readonly<{
  mode: WorkshopEmbedMode;
  preview: WorkshopPreviewContextValue;
  selection: EphemeralWorkshopPreviewFileSelection;
}>) {
  if (mode === 'embed') return <WorkshopTavernSnapshotPicker preview={preview} />;
  return (
    <WorkshopPreviewFilePicker
      compact
      preview={preview}
      selection={selection}
    />
  );
}

export function LocalPreviewWorkspaceView({
  preview,
}: Readonly<{
  preview: WorkshopPreviewContextValue;
}>) {
  const selection = useEphemeralWorkshopPreviewFile(preview.actions);
  const embedMode = useWorkshopEmbedMode();

  return (
    <main className={styles.workspace}>
      {preview.registrySnapshotSource === 'last-known-good' ? (
        <WorkshopPreviewNotice role="status">
          暂时无法检查更新，正在使用上次成功读取的内容。
        </WorkshopPreviewNotice>
      ) : null}
      <div className={styles.setupBar}>
        <LocalPreviewWorkspaceCardPicker
          mode={embedMode}
          preview={preview}
          selection={selection}
        />
      </div>
      <div className={styles.projections}>
        {preview.error ? (
          <WorkshopPreviewNotice role="alert" tone="warning">
            {preview.error.message}
          </WorkshopPreviewNotice>
        ) : null}
        <WorkshopPreviewGraphExplorer busy={selection.importing} preview={preview} />
        <LocalPreviewUnifiedDiff diff={preview.state.projection.diff} />
      </div>
    </main>
  );
}

export function LocalPreviewWorkspace() {
  return <LocalPreviewWorkspaceView preview={useWorkshopPreview()} />;
}
