'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { FileIcon } from 'lucide-react';

import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

import styles from './workshop-preview-panel.module.css';

/**
 * The command bar's line beside the title in Tavern, in place of the file's: whether a character is read and what
 * the page task is doing with it. It reads the same session state as TavernSnapshotPicker and changes nothing. The
 * snapshot carries no character name, so the title says that a character is read rather than naming it.
 */
export function TavernTaskLine({ preview }: Readonly<{ preview: WorkshopPreviewContextValue }>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const { bridge, operation } = preview.tavern;
  const hasCard = preview.state.card !== null;
  const [title, detail] = bridge.status === 'unavailable' || bridge.status === 'connecting'
    ? [t('tavern.line.connecting'), t('tavern.line.noneDetail')]
    : bridge.status === 'failed'
      ? [t('tavern.line.failed'), t('tavern.line.failedDetail')]
      : bridge.status === 'invalidated'
        ? [t('tavern.line.expired'), t('tavern.line.expiredDetail')]
        : operation.status === 'capturing'
          ? [t(hasCard ? 'tavern.line.read' : 'tavern.line.none'), t('tavern.line.reading')]
          : operation.status === 'applying'
            ? [t('tavern.line.read'), t('tavern.line.saving')]
            : operation.status === 'prepared'
              ? [t('tavern.line.read'), t('tavern.line.prepared')]
              : hasCard
                ? [t('tavern.line.read'), t('tavern.line.readDetail')]
                : [t('tavern.line.none'), t('tavern.line.noneDetail')];
  return (
    <p aria-live="polite">
      {/* The card's icon leads the line, as the file's does. */}
      <FileIcon aria-hidden="true" className={styles.fileIcon} />
      <span><strong>{title}</strong></span>
      <span>{detail}</span>
    </p>
  );
}
