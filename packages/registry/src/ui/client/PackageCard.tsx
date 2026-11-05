'use client';

import { useLocale } from '@daoyuan/i18n/react';

import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import type { ReactNode } from 'react';

import {
  formatPublishedDateCompact,
  packagePageRoute,
} from '@daoyuan/registry/domain/presentation';
import type { PublicPackageListItemV1 } from '@daoyuan/registry/domain/contracts';
import { PackageCardMedia } from './PackageCardMedia';
import { PackageDownloadCount } from '@daoyuan/registry/ui/PackageDownloadCount';
import { PackageTags } from '@daoyuan/registry/ui/PackageTags';
import { PackageTypeBadge } from '@daoyuan/registry/ui/PackageTypeBadge';
import { PublisherIdentity } from './PublisherIdentity';

interface PackageCardProps {
  item: PublicPackageListItemV1;
  downloadCount: number | null;
  action?: ReactNode;
  /** Installation status in the cover state layer; page composition supplies the shared state. */
  status?: ReactNode;
  /**
 * Directory cards show publisher identity. Publisher pages already have that identity above, so false avoids
 * repeating it on every card.
 */
  showPublisher?: boolean;
}

export function PackageCard({
  item,
  action,
  downloadCount,
  status,
  showPublisher = true,
}: PackageCardProps) {
  const { locale } = useLocale();
  const metadata = (
    <div className="c-pub-card__meta">
      {showPublisher ? <PublisherIdentity publisher={item.publisher} variant="compact" /> : null}
      <PackageDownloadCount count={downloadCount} />
      <time dateTime={item.latestRelease.publishedAt}>
        {formatPublishedDateCompact(item.latestRelease.publishedAt, locale)}
      </time>
    </div>
  );
  return (
    <article className="c-pub-card c-pub-card--gallery">
      <PackageCardMedia
        packageId={item.packageId}
        sizes="(min-width: 100rem) 15vw, (min-width: 80rem) 18vw, (min-width: 64rem) 22vw, (min-width: 40rem) 45vw, calc(50vw - 1.5rem)"
        thumbnail={item.thumbnail}
        title={item.latestRelease.displayName}
      >
        <span className="c-pub-card__type">
          <PackageTypeBadge type={item.type} />
        </span>
        <div className="c-pub-card__media-state">
          <span className="c-pub-card__media-version" title={`v${item.latestRelease.version}`}>v{item.latestRelease.version}</span>
          {status}
        </div>
        <div className="c-pub-card__media-meta">{metadata}</div>
      </PackageCardMedia>
      <div className="c-pub-card__body">
        <div className="c-pub-card__header">
          <h2 className="c-pub-card__title">
            <IntentPrefetchLink href={packagePageRoute(item.packageId)} prefetchMode="full">
              {item.latestRelease.displayName}
            </IntentPrefetchLink>
          </h2>
        </div>
        <p className="c-pub-card__summary">{item.latestRelease.summary}</p>
        <PackageTags tags={item.latestRelease.tags} />
        <div className="c-pub-card__footer">
          {action ? <div className="c-pub-card__actions">{action}</div> : null}
        </div>
      </div>
    </article>
  );
}
