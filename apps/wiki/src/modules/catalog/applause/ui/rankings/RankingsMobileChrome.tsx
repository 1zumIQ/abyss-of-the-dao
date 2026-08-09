'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, CalendarDays, Flame, Moon } from 'lucide-react';

import { versionPath } from '@daoyuan/catalog/versioning/normalization';
import {
  MobileShellChrome,
  type MobileShellMenuItem,
} from '@daoyuan/ui/mobile-shell';

import { useUserPreferences } from '@/modules/catalog/preferences/client/UserPreferencesProvider';

import type { RankingsPeriodLatest } from './RankingsPeriodNav';

/** Registers the mobile-shell top bar title and the board quick-navigation menu. */
export function RankingsMobileChrome({ latest }: { latest: RankingsPeriodLatest }) {
  const router = useRouter();
  const { defaultVersion } = useUserPreferences();

  const periodItems: MobileShellMenuItem[] = [];
  if (latest.weekly) {
    const href = `/applause/rankings/weekly/${latest.weekly}` as Route;
    periodItems.push({
      kind: 'action',
      key: 'weekly',
      label: '最新周榜',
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
      label: '最新月榜',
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
      label: '最新年榜',
      trailing: latest.yearly,
      icon: CalendarDays,
      onSelect: () => router.push(href),
    });
  }

  return (
    <MobileShellChrome
      title="排行榜"
      leadingActions={(
        <Link
          href={versionPath(defaultVersion) as Route}
          prefetch={false}
          className="c-mobile-topbar__action c-rankings-board__mobile-back"
          aria-label="返回人物小全"
          title="返回人物小全"
        >
          <ArrowLeft aria-hidden="true" />
        </Link>
      )}
      menu={{
        label: '榜单导航与设置',
        items: [
          { kind: 'label', key: 'boards-label', label: '历史榜单' },
          ...periodItems,
        ],
      }}
    />
  );
}
