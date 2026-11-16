'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { localPreviewWorkspaceMessages } from '@daoyuan/previewer/ui/workspace-messages';

import { Button } from '@daoyuan/ui/button';
import { MobileShellDockAction } from '@daoyuan/ui/mobile-shell';
import { FolderOpen } from 'lucide-react';
import { useId, type ChangeEvent, type ReactNode } from 'react';

import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import { HelpHint } from '@daoyuan/ui/help-hint';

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
      <HelpHint label={t("json_file")}>
        {t("sillytavern_character_card_json_up_to_16_mib")}</HelpHint>
    </div>
  );

  const input = (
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
  );

  const mobileAction = (
    <MobileShellDockAction
      disabled={state.readOnly}
      icon={<FolderOpen aria-hidden="true" />}
      loading={importing}
      onClick={() => {
        inputRef.current?.click();
      }}
      variant="primary"
    >
      {fileActionLabel}
    </MobileShellDockAction>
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

  return children({ action, input, details, mobileAction });
}
