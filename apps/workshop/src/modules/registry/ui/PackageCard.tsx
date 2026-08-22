import Link from 'next/link';
import type { ReactNode } from 'react';

import {
  formatPublishedDate,
  packagePageRoute,
} from '@/modules/registry/domain/presentation';
import type { PublicPackageListItemV2 } from '@/modules/registry/domain/contracts';
import { PackageCardMedia } from './PackageCardMedia';
import { PackageDownloadCount } from './PackageDownloadCount';
import { PackageTypeBadge } from './PackageTypeBadge';
import { PublisherIdentity } from './PublisherIdentity';

export interface PackageCardProps {
  item: PublicPackageListItemV2;
  downloadCount: number | null;
  action?: ReactNode;
  /** 标题行右端的安装状态;与操作区共享状态,由页面组合传入。 */
  status?: ReactNode;
  /**
   * 目录页卡片显示发布者署名;发布者详情页顶部已有作者身份,
   * 传 false 避免每张卡片重复同一署名。
   */
  showPublisher?: boolean;
}

/**
 * 横向紧凑卡片:左侧封面条纹,右侧依次为标题行(标题 + 行内版本号 +
 * 右端安装状态)、两行摘要与单行元信息;不展示 packageId,
 * 点击标题外区域同样进入详情。
 */
export function PackageCard({
  item,
  action,
  downloadCount,
  status,
  showPublisher = true,
}: PackageCardProps) {
  return (
    <article className="c-pub-card">
      <div className="c-pub-card__media">
        <PackageCardMedia
          packageId={item.packageId}
          thumbnail={item.thumbnail}
          title={item.latestRelease.displayName}
        />
      </div>
      <div className="c-pub-card__body">
        <div className="c-pub-card__head">
          <h2 className="c-pub-card__title">
            <Link href={packagePageRoute(item.packageId)}>
              {item.latestRelease.displayName}
            </Link>{' '}
            <span className="c-pub-card__version">v{item.latestRelease.version}</span>
          </h2>
          {status}
        </div>
        <p className="c-pub-card__summary">{item.latestRelease.summary}</p>
        <div className="c-pub-card__meta">
          <PackageTypeBadge type={item.type} />
          {showPublisher ? (
            <PublisherIdentity publisher={item.publisher} variant="compact" />
          ) : null}
          <PackageDownloadCount count={downloadCount} />
          <time dateTime={item.latestRelease.publishedAt}>
            {formatPublishedDate(item.latestRelease.publishedAt)}
          </time>
        </div>
        {action ? <div className="c-pub-card__actions">{action}</div> : null}
      </div>
    </article>
  );
}
