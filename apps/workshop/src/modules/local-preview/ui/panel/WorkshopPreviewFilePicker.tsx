'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { localPreviewWorkspaceMessages } from '@/modules/local-preview/ui/components/workspace-messages';

import { Button } from '@daoyuan/ui/button';
import { FolderOpen } from 'lucide-react';
import { useId, type ChangeEvent, type ReactNode } from 'react';

import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';
import { WorkshopHelpHint } from '@/modules/shell/ui/WorkshopHelpHint';

import type { EphemeralWorkshopPreviewFileSelection } from './useEphemeralWorkshopPreviewFile';
import styles from './workshop-preview-panel.module.css';

export interface WorkshopPreviewFilePickerRenderProps {
  /** Header file-picker action slot, including the hidden file input. */
  action: ReactNode;
  /** Setup slot for file status and guidance. */
  details: ReactNode;
  /** Mobile topbar action slot with inverted yellow emphasis. */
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
  const t = useTranslations(localPreviewWorkspaceMessages);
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
    ? t("reading_locally")
    : state.readOnly
      ? t("select_again_after_refreshing")
      : hasCard ? t("replace_json_file") : t("select_json_file");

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
        <WorkshopHelpHint label={t("json_file")}>
          {t("sillytavern_character_card_json_up_to_16_mib")}</WorkshopHelpHint>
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
          ? t("loaded_value", { value1: selectedFileName })
          : hasCard ? t("character_card_loaded_in_this_session") : t("no_file_selected")}
      </span>
      {hasCard ? (
        <span className={styles.fileHint} data-tone="warning">
          {t("replacing_the_file_resets_the_current_adjustments")}</span>
      ) : null}
    </p>
  );

  return children({ action, details, mobileAction });
}
