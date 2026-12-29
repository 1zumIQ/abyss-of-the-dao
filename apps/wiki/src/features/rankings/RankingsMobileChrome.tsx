'use client';
import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';

import type { Route } from 'next';
import { PageLink } from '@daoyuan/ui/page-link';
import { returnToEarlierEntry } from '@daoyuan/ui/return-navigation';
import { useRouter } from 'next/navigation';
import { ArrowLeft, CalendarDays, Flame, Moon } from 'lucide-react';

import { versionPath } from '@daoyuan/content/versioning';
import {
  MobileShellChrome,
  MobileShellTopBarBack,
  type MobileShellMenuItem,
} from '@daoyuan/ui/mobile-shell';

import { useUserPreferences } from '@/features/preferences/UserPreferencesProvider';

import {
  rankingsBoardPath,
  type ApplauseBoardPeriodArchive,
} from '@/features/rankings/rankings-presentation';

const LATEST_BOARDS = [
  { kind: 'weekly', label: 'latestWeeklyRankings', icon: Flame },
  { kind: 'monthly', label: 'latestMonthlyRankings', icon: Moon },
  { kind: 'yearly', label: 'latestYearlyRankings', icon: CalendarDays },
] as const;

/** Registers the mobile-shell top bar title, its back button and the board quick-navigation menu. */
export function RankingsMobileChrome({ periods }: { periods: ApplauseBoardPeriodArchive }) {
  const t = useTranslations(messages);
  const router = useRouter();
  const { defaultVersion } = useUserPreferences();

  const periodItems = LATEST_BOARDS.flatMap(({ kind, label, icon }): MobileShellMenuItem[] => {
    const periodId = periods[kind].at(-1);
    return periodId
      ? [{
          kind: 'action',
          key: kind,
          label: t(label),
          trailing: periodId,
          icon,
          onSelect: () => router.push(rankingsBoardPath(kind, periodId)),
        }]
      : [];
  });

  return (
    <>
    <MobileShellTopBarBack>
      <PageLink
        href={versionPath(defaultVersion) as Route}
        onClick={returnToEarlierEntry}
        prefetch={false}
        className="c-back-button"
        aria-label={t('returnToCharacterCatalog')}
        title={t('returnToCharacterCatalog')}
      >
        <ArrowLeft aria-hidden="true" />
      </PageLink>
    </MobileShellTopBarBack>
    <MobileShellChrome
      title={t('rankings')}
      menu={{
        label: t('rankingsNavigationSettings'),
        items: [
          { kind: 'label', key: 'boards-label', label: t('historicalRankings') },
          ...periodItems,
        ],
      }}
    />
    </>
  );
}
