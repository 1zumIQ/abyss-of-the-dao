'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { CopyDiagnosticsButton } from '@daoyuan/ui/diagnostics';
import { useToast } from '@daoyuan/ui/toast';
import { formatWikiFailureReport } from '@daoyuan/wiki-observability/client';
import { useEffect, useState } from 'react';

import { useUserPreferences } from '@/features/preferences/UserPreferencesProvider';
import { type LocalStorageIssue } from '@/features/preferences/useLocalStorage';

import { favoriteStorageMessages } from "./messages";

const FAVORITE_STORAGE_TOAST_ID = 'wiki-favorite-storage';

/**
 * The canonical copied report of a favorites storage issue, without stored
 * content. It names no diagnostic ID: the issue is a browser storage state the
 * notice explains, not an error any report records.
 */
function formatFavoriteStorageDiagnostics(issue: LocalStorageIssue, time: number): string {
  if (issue.kind === 'unavailable') {
    return formatWikiFailureReport({
      time,
      operation: issue.operation === 'read' ? 'read_favorites' : 'save_favorites',
      reason: 'storage.unavailable',
      facts: [['Saved favorites', issue.operation === 'read' ? 'unknown_kept' : 'not_saved']],
    });
  }
  return formatWikiFailureReport({
    time,
    operation: 'read_favorites',
    reason: `storage.unreadable.${issue.reason}`,
    facts: [
      ['Stored schema version', issue.schemaVersion ?? 'none'],
      ['Stored bytes', issue.byteLength],
      ['Saved favorites', 'kept'],
    ],
  });
}

/** Tells the user when favorites in memory differ from the ones the browser keeps. */
export function FavoriteStorageNotice() {
  const t = useTranslations(favoriteStorageMessages);
  const { showToast, closeToast } = useToast();
  const { favoriteStorage, isFavoriteListHydrated } = useUserPreferences();
  const { issue, replaceStored } = favoriteStorage;
  const [dismissed, setDismissed] = useState<LocalStorageIssue | null>(null);
  const active = isFavoriteListHydrated && issue !== null && issue !== dismissed;

  useEffect(() => {
    if (!active) {
      closeToast(FAVORITE_STORAGE_TOAST_ID);
      return;
    }
    const readFailed = issue.kind === 'unavailable' && issue.operation === 'read';
    const message = issue.kind === 'unreadable'
      ? t('unreadableTitle')
      : readFailed ? t('readUnavailableTitle') : t('writeFailedTitle');
    const description = issue.kind === 'unreadable'
      ? issue.reason === 'future-version' ? t('futureVersionDescription') : t('unreadableDescription')
      : readFailed ? t('readUnavailableDescription') : t('writeFailedDescription');
    showToast({
      id: FAVORITE_STORAGE_TOAST_ID,
      message,
      description,
      tone: 'warning',
      persistent: true,
      actions: (
        <>
          {issue.kind === 'unreadable' && issue.reason === 'future-version' ? (
            <Button type="button" size="sm" variant="outline" onClick={() => window.location.reload()}>
              {t('reload')}
            </Button>
          ) : null}
          {issue.kind === 'unreadable' && issue.reason !== 'future-version' ? (
            <Button type="button" size="sm" variant="outline" onClick={replaceStored}>
              {t('replaceSaved')}
            </Button>
          ) : null}
          <CopyDiagnosticsButton
            report={formatFavoriteStorageDiagnostics(issue, Date.now())}
            label={t('copyDiagnostics')}
          />
        </>
      ),
      onDismiss: () => setDismissed(issue),
    });
  }, [active, closeToast, issue, replaceStored, showToast, t]);

  useEffect(() => () => closeToast(FAVORITE_STORAGE_TOAST_ID), [closeToast]);

  return null;
}
