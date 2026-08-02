import Link from 'next/link';
import type { ReactNode } from 'react';

import {
  formatPublishedDate,
  packagePageRoute,
} from '@/modules/registry/domain/presentation';
import type { PublicPackageListItemV2 } from '@/modules/registry/domain/contracts';
import { PackageCardMedia } from './PackageCardMedia';
import { PackageTypeBadge } from './PackageTypeBadge';
import { PublisherIdentity } from './PublisherIdentity';

export interface PackageCardProps {
  item: PublicPackageListItemV2;
  action?: ReactNode;
}

export function PackageCard({ item, action }: PackageCardProps) {
  return (
    <article className="c-pub-card">
      <div className="c-pub-card-media">
        <PackageCardMedia
          packageId={item.packageId}
          thumbnail={item.thumbnail}
          title={item.latestRelease.displayName}
        />
      </div>
      <div className="c-pub-card__body">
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
        {action ? <div className="c-pub-card__actions">{action}</div> : null}
        <footer className="c-pub-card__footer">
          <PublisherIdentity publisher={item.publisher} />
          <time dateTime={item.latestRelease.publishedAt}>
            {formatPublishedDate(item.latestRelease.publishedAt)}
          </time>
        </footer>
      </div>
    </article>
  );
}
