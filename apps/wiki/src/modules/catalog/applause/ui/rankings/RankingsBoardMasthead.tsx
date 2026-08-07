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
  return (
    <>
      <header className="c-page-header c-rankings-board__header">
        <div className="c-page-header__copy">
          <h1>
            人物<span className="c-rankings-board__title-accent">热度榜</span>
          </h1>
          <p className="c-rankings-board__subtitle">{subtitle}</p>
        </div>
        <div className="c-page-header__version-control">
          <ThemeToggle className="shrink-0" />
          <WikiMainNavigationLink
            href={versionPath(DEFAULT_VERSION_KEY) as Route}
            className="c-page-header__utility-link c-rankings-board__back-link"
            title="人物小全"
            aria-label="返回人物小全"
          >
            <ArrowLeft />
          </WikiMainNavigationLink>
        </div>
      </header>
      <RankingsPeriodNav {...navProps} />
    </>
  );
}
