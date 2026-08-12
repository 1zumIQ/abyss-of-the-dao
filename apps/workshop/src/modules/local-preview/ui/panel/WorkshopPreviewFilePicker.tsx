'use client';

import { useId, type ChangeEvent } from 'react';

import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';
import { WorkshopSectionHead } from '@/modules/shell/ui/WorkshopSectionHead';

import type { EphemeralWorkshopPreviewFileSelection } from './useEphemeralWorkshopPreviewFile';
import styles from './workshop-preview-panel.module.css';

export interface WorkshopPreviewFilePickerProps {
  preview: WorkshopPreviewContextValue;
  selection: EphemeralWorkshopPreviewFileSelection;
  compact?: boolean;
}

export function WorkshopPreviewFilePicker({
  preview,
  selection,
  compact = false,
}: WorkshopPreviewFilePickerProps) {
  const headingId = useId();
  const inputId = useId();
  const descriptionId = useId();
  const { state } = preview;
  const { importing, inputRef, selectedFileName } = selection;
  const hasCard = state.card !== null;
  const fileSelectionDisabled = importing || state.readOnly;

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.item(0);
    if (!file) return;
    await selection.importFile(file);
  }

  return (
    <section
      aria-labelledby={headingId}
      className={styles.filePanel}
      data-compact={compact || undefined}
      data-has-card={hasCard || undefined}
    >
      <WorkshopSectionHead
        className={styles.componentHead}
        compact
        description="SillyTavern 角色卡 JSON，最大 16 MiB"
        descriptionId={descriptionId}
        headingId={headingId}
        title="选择角色卡"
      />

      <p className={styles.fileName} aria-live="polite">
        {selectedFileName
          ? `已读取：${selectedFileName}`
          : hasCard ? '当前会话已读取角色卡' : '尚未选择文件'}
      </p>

      <div className={styles.fileBody}>
        <label
          className={styles.filePicker}
          data-disabled={fileSelectionDisabled || undefined}
          htmlFor={inputId}
        >
          <span>
            {importing
              ? '正在本地读取'
              : state.readOnly
                ? '刷新后重新选择'
                : hasCard ? '更换 JSON 文件' : '选择 JSON 文件'}
          </span>
        </label>
        <input
          accept=".json,application/json"
          aria-describedby={descriptionId}
          className={styles.fileInput}
          disabled={fileSelectionDisabled}
          id={inputId}
          onChange={(event) => {
            void handleFileChange(event);
          }}
          ref={inputRef}
          type="file"
        />
      </div>

      {hasCard ? (
        <p className={styles.replaceNote}>
          更换文件后，当前调整会重置。
        </p>
      ) : null}
    </section>
  );
}
