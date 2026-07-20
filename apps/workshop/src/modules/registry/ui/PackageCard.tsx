import Link from 'next/link';

import {
  formatPublishedDate,
  packagePageRoute,
  type PublicPackageListItemV1,
} from '@/modules/registry/domain';
import { PackageTypeBadge } from './PackageTypeBadge';
import { PublisherIdentity } from './PublisherIdentity';

export interface PackageCardProps {
  item: PublicPackageListItemV1;
}

export function PackageCard({ item }: PackageCardProps) {
  return (
    <article className="c-pub-card">
      <div className="c-pub-card__meta">
        <PackageTypeBadge type={item.type} />
        <span className="c-pub-card__version">v{item.latestRelease.version}</span>
      </div>
      <h2 className="c-pub-card__title">
        <Link href={packagePageRoute(item.packageId)}>
          {item.latestRelease.displayName}
        </Link>
      </h2>
      <p className="c-pub-card__summary">{item.latestRelease.summary}</p>
      <code className="c-pub-card__id c-truncate">{item.packageId}</code>
      <footer className="c-pub-card__footer">
        <PublisherIdentity publisher={item.publisher} />
        <time dateTime={item.latestRelease.publishedAt}>
          {formatPublishedDate(item.latestRelease.publishedAt)}
        </time>
      </footer>
    </article>
  );
}
