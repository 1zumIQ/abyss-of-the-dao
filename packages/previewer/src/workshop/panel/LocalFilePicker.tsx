'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { localPreviewWorkspaceMessages } from '@daoyuan/previewer/ui/workspace-messages';

import { Button } from '@daoyuan/ui/button';
import { MobileShellDockAction } from '@daoyuan/ui/mobile-shell';
import { FileIcon, FolderOpen } from 'lucide-react';
import { useId, type ChangeEvent, type ReactNode } from 'react';

import type { ConfigurationEmptyCanvasFile } from '@daoyuan/previewer/ui/components/ConfigurationWorkbench';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import { useReplaceGuard } from '@daoyuan/previewer/workshop/session/useReplaceGuard';

import type { EphemeralFileSelection } from './useEphemeralFileSelection';
import styles from './workshop-preview-panel.module.css';

interface LocalFilePickerRenderProps {
  /** Header file-picker action slot, including the hidden file input. */
  action: ReactNode;
  /** Always-mounted native input shared by the desktop label and mobile button. */
  input: ReactNode;
  /** Setup slot for file status and guidance. */
  details: ReactNode;
  /** The file picker as the primary action of the mobile shell's dock. */
  mobileAction: ReactNode;
  /** The empty canvas's own Select JSON file and its drop target, through the same input and import. */
  emptyCanvas: ConfigurationEmptyCanvasFile;
}

export interface LocalFilePickerProps {
  children(props: LocalFilePickerRenderProps): ReactNode;
  preview: WorkshopPreviewContextValue;
  selection: EphemeralFileSelection;
}

/**
 * The independent Workshop deployment accepts a local JSON file, mirroring
 * the Tavern embed's snapshot picker: both yield a header action and a
 * setup-bar detail strip for the same shared Worker session, so the
 * deployment surface only swaps the picker.
 */
export function LocalFilePicker({
  children,
  preview,
  selection,
}: LocalFilePickerProps) {
  const t = useTranslations(localPreviewWorkspaceMessages);
  const inputId = useId();
  const statusId = useId();
  const { state } = preview;
  const { importing, inputRef, selectedFileName } = selection;
  const hasCard = state.card !== null;
  const fileSelectionDisabled = importing || state.readOnly;
  const { dialog, replace } = useReplaceGuard(preview, 'file');
  const importFile = (file: File) => replace(() => void selection.importFile(file), selection.clearChoice);

  function handleFileChange(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.currentTarget.files?.item(0);
    if (file) importFile(file);
  }

  const fileActionLabel = importing
    ? t("reading_locally")
    : state.readOnly
      ? t("select_again_after_refreshing")
      : hasCard ? t("replace_json_file") : t("select_json_file");

  const action = (
    <div className={styles.filePickerDesktopGroup}>
      <Button
        asChild
        className={styles.filePickerButton}
        data-disabled={fileSelectionDisabled || undefined}
        variant={hasCard ? 'outline' : 'default'}
      >
        <label htmlFor={inputId}>
          <FolderOpen aria-hidden="true" data-icon="inline-start" />
          {fileActionLabel}
        </label>
      </Button>
    </div>
  );

  const input = (
    <>
      <input
        accept=".json,application/json"
        aria-describedby={statusId}
        className={styles.fileInput}
        disabled={fileSelectionDisabled}
        id={inputId}
        onChange={handleFileChange}
        ref={inputRef}
        type="file"
      />
      {dialog}
    </>
  );

  const mobileAction = (
    <MobileShellDockAction
      disabled={state.readOnly}
      icon={<FolderOpen aria-hidden="true" />}
      loading={importing}
      onClick={() => {
        inputRef.current?.click();
      }}
      // Once a card is read, replacing it is no longer the page's main task.
      variant={hasCard ? 'secondary' : 'primary'}
    >
      {importing ? t("reading_locally_busy") : fileActionLabel}
    </MobileShellDockAction>
  );

  // The file's name, then what replacing it does, or the format before a card is read.
  const details = (
    <p className={styles.fileStrip}>
      <FileIcon aria-hidden="true" className={styles.fileIcon} />
      <span aria-live="polite" className={styles.fileName} id={statusId}>
        <strong>
          {selectedFileName
            ?? (hasCard ? t("character_card_loaded_in_this_session") : t("no_file_selected"))}
        </strong>
      </span>
      <span className={styles.fileHint}>
        {hasCard ? t("loaded_replacing_the_file_resets_adjustments") : t("sillytavern_character_card_json_up_to_16_mib")}
      </span>
    </p>
  );

  const emptyCanvas: ConfigurationEmptyCanvasFile = {
    action: (
      <Button
        disabled={fileSelectionDisabled}
        onClick={() => {
          inputRef.current?.click();
        }}
        type="button"
      >
        <FolderOpen aria-hidden="true" data-icon="inline-start" />
        {fileActionLabel}
      </Button>
    ),
    disabled: fileSelectionDisabled,
    onDropFile: (file) => {
      if (fileSelectionDisabled) return;
      importFile(file);
    },
  };

  return children({ action, input, details, emptyCanvas, mobileAction });
}
