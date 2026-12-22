'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';

import type { ConsumerPackagePageV1 } from '@daoyuan/registry/domain/public-index-query';
import {
  exactReleasePageRoute,
  formatPublishedDate,
  packagePageRoute,
} from '@daoyuan/registry/domain/presentation';

import { Badge } from '@daoyuan/ui/badge';

interface ReleaseHistoryProps {
  history: Readonly<{
    packageId: string;
    releases: readonly Pick<
      ConsumerPackagePageV1['history']['releases'][number],
      'version' | 'displayName' | 'publishedAt' | 'availability'
    >[];
  }>;
  selectedVersion: string | null;
  latestAvailableVersion: string | null;
}

export function ReleaseHistory({
  history,
  selectedVersion,
  latestAvailableVersion,
}: ReleaseHistoryProps) {
  const t = useTranslations(registryMessages);
  const { locale } = useLocale();
  return (
    <section
      className="c-pub-side-section c-pub-history"
      aria-labelledby="release-history-title"
    >
      <div className="c-pub-side-section__head">
        <h2 className="c-pub-side-section__title" id="release-history-title">
          {t("version_history")}</h2>
        <span className="c-pub-side-section__meta">
          {history.releases.length} {t("versions")}</span>
      </div>
      <ol className="c-pub-history__list">
        {history.releases.map((release) => {
          const current = release.version === selectedVersion;
          const latestAvailable = release.version === latestAvailableVersion;
          const href = latestAvailable
            ? packagePageRoute(history.packageId)
            : exactReleasePageRoute(history.packageId, release.version);
          return (
            <li key={release.version}>
              <IntentPrefetchLink
                className="c-pub-history__item"
                href={href}
                prefetchMode="full"
                // Versions are views of one package page: switching replaces the entry, so Back leaves the
                // package instead of walking through every version visited.
                replace
                aria-current={current ? 'page' : undefined}
              >
                <span className="c-pub-history__version">
                  <strong>v{release.version}</strong>
                  {release.availability === 'yanked' ? (
                    <Badge variant="secondary">{t("withdrawn")}</Badge>
                  ) : latestAvailable ? (
                    <Badge variant="outline">{t("currently_installable")}</Badge>
                  ) : null}
                </span>
                <span className="c-pub-history__name c-truncate">
                  {release.displayName}
                </span>
                <time dateTime={release.publishedAt}>
                  {formatPublishedDate(release.publishedAt, locale)}
                </time>
              </IntentPrefetchLink>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
