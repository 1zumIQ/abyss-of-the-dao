'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

/**
 * Where the preview stands with Tavern. `previous` is a card whose baseline a failed read or an unconfirmed save
 * retired: it stays on screen, but only another read makes it savable.
 */
export type TavernStatus =
  | 'connecting' | 'failed' | 'expired' | 'reading' | 'none' | 'read-failed' | 'previous' | 'saving' | 'prepared' | 'read';

export function tavernStatusOf({ state, tavern }: Pick<WorkshopPreviewContextValue, 'state' | 'tavern'>): TavernStatus {
  const { bridge, operation, snapshotAvailable } = tavern;
  switch (bridge.status) {
    case 'unavailable':
    case 'connecting': return 'connecting';
    case 'failed': return 'failed';
    case 'invalidated': return operation.status === 'applying' ? 'saving' : 'expired';
  }
  switch (operation.status) {
    case 'capturing': return 'reading';
    case 'applying': return 'saving';
    case 'prepared': return 'prepared';
  }
  // Expired check data ends the Preview session while Tavern stays connected, and then no read is possible.
  if (state.readOnly) return 'expired';
  if (state.card !== null) return snapshotAvailable ? 'read' : 'previous';
  return operation.status === 'failed' ? 'read-failed' : 'none';
}

export type TavernStatusCopy = Readonly<{
  status: TavernStatus;
  title: string;
  detail: string;
  /** The card on screen is not the character's current state, and only the step in `detail` changes that. */
  outdated: boolean;
}>;

/** One wording for the command bar's line, the empty page, the phone page and the dock, naming a step that is possible. */
export function useTavernStatus(preview: Pick<WorkshopPreviewContextValue, 'state' | 'tavern'>): TavernStatusCopy {
  const t = useTranslations(localPreviewMessages);
  const status = tavernStatusOf(preview);
  const hasCard = preview.state.card !== null;
  const { bridge } = preview.tavern;
  const copy = (detail: string, outdated = false) => ({ status, title: t(`tavern.${status}`), detail, outdated });
  switch (status) {
    case 'failed':
    case 'expired':
      return copy(t(
        // An unconfirmed save keeps Workshop open until Tavern settles it.
        bridge.status === 'invalidated' && !bridge.dismissible ? 'tavern.reopenLater'
          : hasCard ? 'tavern.reopenPrevious' : 'tavern.reopen',
      ), hasCard);
    case 'reading':
      return copy(t(hasCard ? 'tavern.readingPrevious' : 'tavern.source'));
    case 'connecting':
    case 'none':
      return copy(t('tavern.source'));
    default:
      return copy(t(`tavern.${status}.detail`), status === 'previous');
  }
}
