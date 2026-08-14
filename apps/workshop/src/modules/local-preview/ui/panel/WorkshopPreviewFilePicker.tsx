'use client';

import { Button } from '@daoyuan/ui/button';
import { FolderOpen } from 'lucide-react';
import { useId, type ChangeEvent, type ReactNode } from 'react';

import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';
import { WorkshopHelpHint } from '@/modules/shell/ui/WorkshopHelpHint';

import type { EphemeralWorkshopPreviewFileSelection } from './useEphemeralWorkshopPreviewFile';
import styles from './workshop-preview-panel.module.css';

export interface WorkshopPreviewFilePickerRenderProps {
  /** 页头操作槽:文件选择触发按钮(含隐藏 file input)。 */
  action: ReactNode;
  /** setup 槽:文件状态行与提示。 */
  details: ReactNode;
  /** 移动端顶栏操作槽:黄色反色高亮按钮。 */
  mobileAction: ReactNode;
}

export interface WorkshopPreviewFilePickerProps {
  children(props: WorkshopPreviewFilePickerRenderProps): ReactNode;
  preview: WorkshopPreviewContextValue;
  selection: EphemeralWorkshopPreviewFileSelection;
}

/**
 * The independent Workshop deployment accepts a local JSON file, mirroring
 * the Tavern embed's snapshot picker: both yield a header action and a
 * setup-bar detail strip for the same shared Worker session, so the
 * deployment surface only swaps the picker.
 */
export function WorkshopPreviewFilePicker({
  children,
  preview,
  selection,
}: WorkshopPreviewFilePickerProps) {
  const inputId = useId();
  const statusId = useId();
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

  const fileActionLabel = importing
    ? '正在本地读取'
    : state.readOnly
      ? '刷新后重新选择'
      : hasCard ? '更换 JSON 文件' : '选择 JSON 文件';

  const action = (
    <>
      <div className={styles.filePickerDesktopGroup}>
        <Button
          asChild
          className={styles.filePickerButton}
          data-disabled={fileSelectionDisabled || undefined}
          variant={hasCard ? 'outline' : 'default'}
        >
          <label htmlFor={inputId}>
            {fileActionLabel}
          </label>
        </Button>
        <WorkshopHelpHint label="JSON 文件">
          SillyTavern 角色卡 JSON，最大 16 MiB
        </WorkshopHelpHint>
      </div>
      <input
        accept=".json,application/json"
        aria-describedby={statusId}
        className={styles.fileInput}
        disabled={fileSelectionDisabled}
        id={inputId}
        onChange={(event) => {
          void handleFileChange(event);
        }}
        ref={inputRef}
        type="file"
      />
    </>
  );

  const mobileAction = (
    <button
      aria-label={fileActionLabel}
      className="c-mobile-topbar__action c-mobile-topbar__action--highlight"
      disabled={fileSelectionDisabled}
      onClick={() => {
        inputRef.current?.click();
      }}
      title={fileActionLabel}
      type="button"
    >
      <FolderOpen aria-hidden="true" />
    </button>
  );

  const details = (
    <p className={styles.fileStrip}>
      <span aria-live="polite" className={styles.fileName} id={statusId}>
        {selectedFileName
          ? `已读取：${selectedFileName}`
          : hasCard ? '当前会话已读取角色卡' : '尚未选择文件'}
      </span>
      {hasCard ? (
        <span className={styles.fileHint} data-tone="warning">
          更换文件后，当前调整会重置。
        </span>
      ) : null}
    </p>
  );

  return children({ action, details, mobileAction });
}
