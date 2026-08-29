import Link from 'next/link';
import type { ReactNode } from 'react';

import {
  formatPublishedDateCompact,
  packagePageRoute,
} from '@/modules/registry/domain/presentation';
import type { PublicPackageListItemV1 } from '@/modules/registry/domain/contracts';
import { PackageCardMedia } from './PackageCardMedia';
import { PackageDownloadCount } from './PackageDownloadCount';
import { PackageTags } from './PackageTags';
import { PackageTypeBadge } from './PackageTypeBadge';
import { PublisherIdentity } from './PublisherIdentity';

export interface PackageCardProps {
  item: PublicPackageListItemV1;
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

/**
 * 横向紧凑卡片:左侧加宽封面(类型徽章悬浮其左下角),右侧依次为标题与
 * 右对齐版本号、固定两行摘要、可折行的单行元信息与操作区;安装状态
 * 仅在持有实质信息时呈现于操作区下方。不展示 packageId,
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
      <PackageCardMedia
        packageId={item.packageId}
        thumbnail={item.thumbnail}
        title={item.latestRelease.displayName}
      >
        <span className="c-pub-card__type">
          <PackageTypeBadge type={item.type} />
        </span>
      </PackageCardMedia>
      <div className="c-pub-card__body">
        <div className="c-pub-card__header">
          <h2 className="c-pub-card__title">
            <Link href={packagePageRoute(item.packageId)}>
              {item.latestRelease.displayName}
            </Link>
          </h2>
          <span className="c-pub-card__version">v{item.latestRelease.version}</span>
        </div>
        <p className="c-pub-card__summary">{item.latestRelease.summary}</p>
        <PackageTags tags={item.latestRelease.tags} />
        <div className="c-pub-card__meta">
          {showPublisher ? (
            <PublisherIdentity publisher={item.publisher} variant="compact" />
          ) : null}
          <PackageDownloadCount count={downloadCount} />
          <time dateTime={item.latestRelease.publishedAt}>
            {formatPublishedDateCompact(item.latestRelease.publishedAt)}
          </time>
        </div>
        {action ? <div className="c-pub-card__actions">{action}</div> : null}
        {status}
      </div>
    </article>
  );
}
