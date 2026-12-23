'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';
import { MobileShellStatus } from '@daoyuan/ui/mobile-shell';

import type { DirectoryRanking } from './use-directory-ranking';

/**
 * A blocked download ranking in words. Phones show it with its action on the status line under the page title,
 * because the sort control sits inside the menu there; that line is a live region, so the hidden one serves wider
 * layouts only.
 */
export function DirectoryRankingStatus({ ranking }: Readonly<{ ranking: DirectoryRanking }>) {
  const t = useTranslations(registryMessages);
  const blocked = ranking.state === 'blocked' ? ranking : null;

  return (
    <>
      {/* Mounted before it has anything to say, so the first change is announced. */}
      <span aria-atomic="true" aria-live="polite" className="c-directory-ranking-announcement sr-only">
        {blocked ? <>{t(blocked.reason.title)} {t(blocked.reason.detail)}</>
          : ranking.state === 'recovered' ? t('sorted_by_downloads') : null}
      </span>
      {blocked ? (
        <MobileShellStatus
          indicator
          label={t(blocked.reason.title)}
          tone="warning"
          action={blocked.action
            ? { label: t(blocked.action.label), pending: blocked.retrying, onSelect: blocked.action.onSelect }
            : undefined}
        />
      ) : null}
    </>
  );
}
