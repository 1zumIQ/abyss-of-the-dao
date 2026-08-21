import type { ReactNode } from 'react';

import type {
  PublicPackageListItemV2,
  PublicPublisherDetailV1,
} from '@/modules/registry/domain/contracts';
import { publisherInitial } from '@/modules/registry/domain/presentation';

import { PackageDirectory } from './PackageDirectory';
import { PublisherPagination } from './PublisherPagination';

export interface PublisherProfileProps<
  Item extends PublicPackageListItemV2 = PublicPackageListItemV2,
> {
  publisher: PublicPublisherDetailV1;
  packages: readonly Item[];
  nextCursor?: string | null;
  renderPackageAction?: (item: Item) => ReactNode;
}

export function PublisherProfile<
  Item extends PublicPackageListItemV2 = PublicPackageListItemV2,
>({
  publisher,
  packages,
  nextCursor = null,
  renderPackageAction,
}: PublisherProfileProps<Item>) {
  return (
    <div className="l-container l-stack">
      {/* 页头即作者身份条:名称与 ID 只出现一次,不再叠加大留白 PageIntro。 */}
      <header className="c-panel c-pub-profile">
        <span className="c-pub-profile__avatar" aria-hidden="true">
          {publisherInitial(publisher.currentDisplayName)}
        </span>
        <div className="c-pub-profile__text">
          <h1 className="c-pub-profile__name">{publisher.currentDisplayName}</h1>
          <code className="c-pub-profile__id">{publisher.publisherId}</code>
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
        />
        <PublisherPagination
          publisherId={publisher.publisherId}
          nextCursor={nextCursor}
        />
      </section>
    </div>
  );
}
