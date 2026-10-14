'use client';

import { messages } from '../messages';
import { LanguageSelect } from '@daoyuan/ui/language-select';
import { useTranslations } from '@daoyuan/i18n/react';
import type { Route } from 'next';
import { ArrowLeft } from 'lucide-react';

import { versionPath } from '@daoyuan/catalog/versioning/normalization';
import { DEFAULT_VERSION_KEY } from '@daoyuan/catalog/versioning/policy';
import { ThemeToggle } from '@daoyuan/ui/theme';

import { WikiMainNavigationLink } from '@/shared/ui/WikiMainNavigationLink';

import {
  RankingsPeriodNav,
  type RankingsPeriodNavProps,
} from './RankingsPeriodNav';

/**
 * Board masthead: the page title and utility controls share the header row;
 * the period switcher sits centered on the row directly beneath it. On mobile
 * the shell top bar already carries the page title, so only the switcher row
 * stays visible.
 */
export function RankingsBoardMasthead({
  subtitle,
  ...navProps
}: { subtitle: string } & RankingsPeriodNavProps) {
  const t = useTranslations(messages);
  return (
    <>
      <header className="c-page-header c-rankings-board__header">
        <div className="c-page-header__copy">
          <h1>{t('rankings')}</h1>
          <p className="c-rankings-board__subtitle">{subtitle}</p>
        </div>
        <div className="c-page-header__version-control">
          <LanguageSelect />
          <ThemeToggle className="shrink-0" />
          <WikiMainNavigationLink
            href={versionPath(DEFAULT_VERSION_KEY) as Route}
            className="c-page-header__utility-link c-rankings-board__back-link"
            title={t('characterCatalog')}
            aria-label={t('returnToCharacterCatalog')}
          >
            <ArrowLeft />
          </WikiMainNavigationLink>
        </div>
      </header>
      <RankingsPeriodNav {...navProps} />
    </>
  );
}
