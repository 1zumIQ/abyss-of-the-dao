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
    <article className="c-package-card">
      <div className="c-package-card__meta">
        <PackageTypeBadge type={item.type} />
        <span>v{item.latestRelease.version}</span>
      </div>
      <div className="c-package-card__body">
        <h2>
          <Link href={packagePageRoute(item.packageId)}>
            {item.latestRelease.displayName}
          </Link>
        </h2>
        <p>{item.latestRelease.summary}</p>
      </div>
      <code className="c-package-card__id">{item.packageId}</code>
      <footer className="c-package-card__footer">
        <PublisherIdentity publisher={item.publisher} />
        <time dateTime={item.latestRelease.publishedAt}>
          {formatPublishedDate(item.latestRelease.publishedAt)}
        </time>
      </footer>
    </article>
  );
}
