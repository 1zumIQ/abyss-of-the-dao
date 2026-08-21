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
  /**
   * 目录页卡片显示发布者署名;发布者详情页顶部已有作者身份,
   * 传 false 避免每张卡片重复同一署名。
   */
  showPublisher?: boolean;
}

export function PackageCard({
  item,
  action,
  showPublisher = true,
}: PackageCardProps) {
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
        {action ? <div className="c-pub-card__actions">{action}</div> : null}
        <footer
          className={showPublisher
            ? 'c-pub-card__footer'
            : 'c-pub-card__footer c-pub-card__footer--end'}
        >
          {showPublisher ? <PublisherIdentity publisher={item.publisher} /> : null}
          <time dateTime={item.latestRelease.publishedAt}>
            {formatPublishedDate(item.latestRelease.publishedAt)}
          </time>
        </footer>
      </div>
    </article>
  );
}
