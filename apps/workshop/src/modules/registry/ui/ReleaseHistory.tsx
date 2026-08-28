import Link from 'next/link';

import {
  exactReleasePageRoute,
  formatPublishedDate,
  packagePageRoute,
} from '@/modules/registry/domain/presentation';

import { RegistryBadge } from './RegistryBadge';

export interface ReleaseHistoryProps {
  history: Readonly<{
    packageId: string;
    releases: readonly Readonly<{
      version: string;
      displayName: string;
      publishedAt: string;
      availability: 'available' | 'yanked';
    }>[];
  }>;
  selectedVersion: string | null;
  latestAvailableVersion: string | null;
}

export function ReleaseHistory({
  history,
  selectedVersion,
  latestAvailableVersion,
}: ReleaseHistoryProps) {
  return (
    <section
      className="c-pub-side-section c-pub-history"
      aria-labelledby="release-history-title"
    >
      <div className="c-pub-side-section__head">
        <h2 className="c-pub-side-section__title" id="release-history-title">
          版本历史
        </h2>
        <span className="c-pub-side-section__meta">
          {history.releases.length} 个版本
        </span>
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
              <Link
                className="c-pub-history__item"
                href={href}
                aria-current={current ? 'page' : undefined}
              >
                <span className="c-pub-history__version">
                  <strong>v{release.version}</strong>
                  {release.availability === 'yanked' ? (
                    <RegistryBadge tone="secondary">已撤回</RegistryBadge>
                  ) : latestAvailable ? (
                    <RegistryBadge tone="outline">当前可安装</RegistryBadge>
                  ) : null}
                </span>
                <span className="c-pub-history__name c-truncate">
                  {release.displayName}
                </span>
                <time dateTime={release.publishedAt}>
                  {formatPublishedDate(release.publishedAt)}
                </time>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
