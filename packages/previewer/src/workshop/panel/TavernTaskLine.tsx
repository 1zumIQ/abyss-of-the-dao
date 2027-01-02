'use client';

import { FileIcon } from 'lucide-react';

import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

import { useTavernStatus } from './tavern-status';
import styles from './workshop-preview-panel.module.css';

/**
 * The command bar's line beside the title in Tavern, in place of the file's. The snapshot carries no character name,
 * so the title says that a character is read rather than naming it. The map says when that character is outdated, where
 * no narrow bar hides it.
 */
export function TavernTaskLine({ preview }: Readonly<{ preview: WorkshopPreviewContextValue }>) {
  const { title, detail, outdated } = useTavernStatus(preview);
  return outdated ? null : (
    <p aria-live="polite">
      {/* The card's icon leads the line, as the file's does. */}
      <FileIcon aria-hidden="true" className={styles.fileIcon} />
      <span><strong>{title}</strong></span>
      <span>{detail}</span>
    </p>
  );
}
