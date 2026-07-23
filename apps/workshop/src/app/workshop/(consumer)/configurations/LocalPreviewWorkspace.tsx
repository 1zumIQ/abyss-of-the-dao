'use client';

import { LocalPreviewUnifiedDiff } from '@/modules/local-preview/ui/components';
import {
  useEphemeralWorkshopPreviewFile,
  WorkshopPreviewFilePicker,
  WorkshopPreviewGraphExplorer,
  WorkshopPreviewNotice,
  WorkshopTavernSnapshotPicker,
} from '@/modules/local-preview/ui/panel';
import {
  useWorkshopPreview,
  type WorkshopPreviewContextValue,
} from '@/modules/local-preview/ui/session';

import styles from './local-preview-workspace.module.css';

export function LocalPreviewWorkspaceView({
  preview,
}: Readonly<{
  preview: WorkshopPreviewContextValue;
}>) {
  const selection = useEphemeralWorkshopPreviewFile(preview.actions);

  return (
    <main className={styles.workspace}>
      {preview.registrySnapshotSource === 'last-known-good' ? (
        <WorkshopPreviewNotice role="status">
          暂时无法检查更新，正在使用上次成功读取的内容。
        </WorkshopPreviewNotice>
      ) : null}
      <div className={styles.setupBar}>
        <WorkshopTavernSnapshotPicker preview={preview} />
        <WorkshopPreviewFilePicker
          compact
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
