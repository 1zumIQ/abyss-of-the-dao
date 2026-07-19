import Link from 'next/link';

import {
  exactReleasePageRoute,
  formatPublishedDate,
  packagePageRoute,
  type PublicReleaseHistoryV1,
} from '@/modules/registry/domain';

import { RegistryBadge } from './RegistryBadge';

export interface ReleaseHistoryProps {
  history: PublicReleaseHistoryV1;
  selectedVersion: string;
}

export function ReleaseHistory({ history, selectedVersion }: ReleaseHistoryProps) {
  return (
    <section className="c-release-history" aria-labelledby="release-history-title">
      <div className="c-section-heading">
        <div>
          <p>Immutable releases</p>
          <h2 id="release-history-title">版本历史</h2>
        </div>
        <span>{history.releases.length} 个正式版本</span>
      </div>
      <ol>
        {history.releases.map((release, index) => {
          const current = release.version === selectedVersion;
          const href = index === 0
            ? packagePageRoute(history.packageId)
            : exactReleasePageRoute(history.packageId, release.version);
          return (
            <li key={release.version}>
              <Link href={href} aria-current={current ? 'page' : undefined}>
                <span>
                  <strong>v{release.version}</strong>
                  {index === 0 ? (
                    <RegistryBadge tone="outline">最新</RegistryBadge>
                  ) : null}
                </span>
                <span>{release.displayName}</span>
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
