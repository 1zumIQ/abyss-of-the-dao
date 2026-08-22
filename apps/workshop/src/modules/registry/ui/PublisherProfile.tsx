import type { ReactNode } from 'react';

import type {
  PublicPackageListItemV2,
  PublicPublisherDetailV1,
} from '@/modules/registry/domain/contracts';

import { PackageDirectory } from './PackageDirectory';
import { PublisherPagination } from './PublisherPagination';

export interface PublisherProfileProps<
  Item extends PublicPackageListItemV2 = PublicPackageListItemV2,
> {
  publisher: PublicPublisherDetailV1;
  packages: readonly Item[];
  nextCursor?: string | null;
  /** 页头头像(含加载失败回退),由 client 页面组合传入。 */
  avatar: ReactNode;
  /** 页顶导航(返回目录链接),由 client 页面组合传入。 */
  backLink?: ReactNode;
  renderPackageAction?: (item: Item) => ReactNode;
  /** 卡片标题行右端的安装状态。 */
  renderPackageStatus?: (item: Item) => ReactNode;
}

export function PublisherProfile<
  Item extends PublicPackageListItemV2 = PublicPackageListItemV2,
>({
  publisher,
  packages,
  nextCursor = null,
  avatar,
  backLink,
  renderPackageAction,
  renderPackageStatus,
}: PublisherProfileProps<Item>) {
  return (
    <div className="l-container l-stack">
      {backLink}
      <header className="c-pub-profile">
        {avatar}
        <div className="c-pub-profile__text">
          <h1 className="c-pub-profile__name">{publisher.currentDisplayName}</h1>
          <code className="c-pub-profile__id">@{publisher.publisherId}</code>
        </div>
      </header>
      <section className="l-stack" aria-labelledby="publisher-packages-title">
        <div className="c-pub-list-head">
          <h2 id="publisher-packages-title" tabIndex={-1}>公开作品</h2>
          <span className="c-pub-list-head__count">{packages.length} 项</span>
        </div>
        <PackageDirectory
          items={packages}
          emptyTitle="该作者还没有公开发布的作品"
          emptyDescription="通过审核并完成发布的版本会出现在这里。"
          showPublisher={false}
          renderAction={renderPackageAction}
          renderStatus={renderPackageStatus}
        />
        <PublisherPagination
          publisherId={publisher.publisherId}
          nextCursor={nextCursor}
        />
      </section>
    </div>
  );
}
