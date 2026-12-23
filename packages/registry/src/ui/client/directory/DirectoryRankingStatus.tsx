'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';
import { MobileShellStatus } from '@daoyuan/ui/mobile-shell';

import { DIRECTORY_RANKING_FAILURES, type DirectoryRanking } from './use-directory-ranking';

/**
 * The chosen download ranking's state in words: announced to assistive technology, and on phones, where the sort
 * control sits inside the menu, shown with its action on the status line under the page title.
 */
export function DirectoryRankingStatus({ active, ranking }: Readonly<{ active: boolean; ranking: DirectoryRanking }>) {
  const t = useTranslations(registryMessages);
  const { state, failure, onRecover } = ranking;
  const copy = active && failure !== null ? DIRECTORY_RANKING_FAILURES[failure] : null;
  const retrying = state === 'retrying';

  return (
    <>
      {/* Mounted before it has anything to say, so the first change is announced. */}
      <span aria-atomic="true" aria-live="polite" className="sr-only">
        {copy ? retrying ? t('loading_download_counts') : <>{t(copy.title)} {t(copy.detail)}</>
          : state === 'recovered' ? t('sorted_by_downloads') : null}
      </span>
      {copy ? (
        <MobileShellStatus
          indicator
          label={retrying ? t('loading_download_counts') : t(copy.status)}
          tone="warning"
          action={retrying || !onRecover ? undefined : { label: t(copy.action), onSelect: onRecover }}
        />
      ) : null}
    </>
  );
}
