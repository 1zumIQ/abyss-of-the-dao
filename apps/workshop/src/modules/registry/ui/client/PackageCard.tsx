'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';

import {
  formatPublishedDateCompact,
  packagePageRoute,
} from '@/modules/registry/domain/presentation';
import type { PublicPackageListItemV1 } from '@/modules/registry/domain/contracts';
import { PackageCardMedia } from '@/modules/registry/ui/PackageCardMedia';
import { PackageDownloadCount } from '@/modules/registry/ui/PackageDownloadCount';
import { PackageTags } from '@/modules/registry/ui/PackageTags';
import { PackageTypeBadge } from '@/modules/registry/ui/PackageTypeBadge';
import { PublisherIdentity } from './PublisherIdentity';

export interface PackageCardProps {
  item: PublicPackageListItemV1;
  layout?: 'list' | 'gallery';
  downloadCount: number | null;
  action?: ReactNode;
  /** 操作区下方的安装状态;与操作区共享状态,由页面组合传入。 */
  status?: ReactNode;
  /**
   * 目录页卡片显示发布者署名;发布者详情页顶部已有作者身份,
   * 传 false 避免每张卡片重复同一署名。
   */
  showPublisher?: boolean;
}

/** Gallery cards put metadata and installation status over the portrait;
 * legacy list consumers keep their horizontal presentation. */
export function PackageCard({
  item,
  layout = 'list',
  action,
  downloadCount,
  status,
  showPublisher = true,
}: PackageCardProps) {
  const metadata = (
    <div className="c-pub-card__meta">
      {showPublisher ? <PublisherIdentity publisher={item.publisher} variant="compact" /> : null}
      <PackageDownloadCount count={downloadCount} />
      <time dateTime={item.latestRelease.publishedAt}>
        {formatPublishedDateCompact(item.latestRelease.publishedAt)}
      </time>
    </div>
  );
  return (
    <article className={layout === 'gallery' ? 'c-pub-card c-pub-card--gallery' : 'c-pub-card'}>
      <PackageCardMedia
        packageId={item.packageId}
        sizes={layout === 'gallery' ? '(min-width: 100rem) 15vw, (min-width: 80rem) 18vw, (min-width: 64rem) 22vw, (min-width: 40rem) 45vw, 92vw' : undefined}
        thumbnail={item.thumbnail}
        title={item.latestRelease.displayName}
      >
        <span className="c-pub-card__type">
          <PackageTypeBadge type={item.type} />
        </span>
        {layout === 'gallery' ? <div className="c-pub-card__media-state">
          <span className="c-pub-card__media-version" title={`v${item.latestRelease.version}`}>v{item.latestRelease.version}</span>
          {status}
        </div> : null}
        {layout === 'gallery' ? <div className="c-pub-card__media-meta">{metadata}</div> : null}
      </PackageCardMedia>
      <div className="c-pub-card__body">
        <div className="c-pub-card__header">
          <h2 className="c-pub-card__title">
            <Link href={packagePageRoute(item.packageId)}>
              {item.latestRelease.displayName}
            </Link>
          </h2>
          {layout !== 'gallery' ? <span className="c-pub-card__version">v{item.latestRelease.version}</span> : null}
        </div>
        <p className="c-pub-card__summary">{item.latestRelease.summary}</p>
        <PackageTags tags={item.latestRelease.tags} />
        <div className="c-pub-card__footer">
          {layout !== 'gallery' ? metadata : null}
          {action ? <div className="c-pub-card__actions">{action}</div> : null}
        </div>
        {layout !== 'gallery' ? status : null}
      </div>
    </article>
  );
}
