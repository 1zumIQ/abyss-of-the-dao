'use client';
import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';

import type { Route } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, CalendarDays, Flame, Moon } from 'lucide-react';

import { versionPath } from '@daoyuan/content/versioning/normalization';
import {
  MobileShellChrome,
  MobileShellTopBarBack,
  type MobileShellMenuItem,
} from '@daoyuan/ui/mobile-shell';

import { useUserPreferences } from '@/features/preferences/UserPreferencesProvider';

import type { RankingsPeriodLatest } from "./RankingsPeriodNav";

/** Registers the mobile-shell top bar title, its back button and the board quick-navigation menu. */
export function RankingsMobileChrome({ latest }: { latest: RankingsPeriodLatest }) {
  const t = useTranslations(messages);
  const router = useRouter();
  const { defaultVersion } = useUserPreferences();

  const periodItems: MobileShellMenuItem[] = [];
  if (latest.weekly) {
    const href = `/applause/rankings/weekly/${latest.weekly}` as Route;
    periodItems.push({
      kind: 'action',
      key: 'weekly',
      label: t('latestWeeklyRankings'),
      trailing: latest.weekly,
      icon: Flame,
      onSelect: () => router.push(href),
    });
  }
  if (latest.monthly) {
    const href = `/applause/rankings/monthly/${latest.monthly}` as Route;
    periodItems.push({
      kind: 'action',
      key: 'monthly',
      label: t('latestMonthlyRankings'),
      trailing: latest.monthly,
      icon: Moon,
      onSelect: () => router.push(href),
    });
  }
  if (latest.yearly) {
    const href = `/applause/rankings/yearly/${latest.yearly}` as Route;
    periodItems.push({
      kind: 'action',
      key: 'yearly',
      label: t('latestYearlyRankings'),
      trailing: latest.yearly,
      icon: CalendarDays,
      onSelect: () => router.push(href),
    });
  }

  return (
    <>
    <MobileShellTopBarBack>
      <Link
        href={versionPath(defaultVersion) as Route}
        prefetch={false}
        className="c-back-button"
        aria-label={t('returnToCharacterCatalog')}
        title={t('returnToCharacterCatalog')}
      >
        <ArrowLeft aria-hidden="true" />
      </Link>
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
