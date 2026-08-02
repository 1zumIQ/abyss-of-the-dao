import type { ReactNode } from 'react';

import type {
  PublicPackageListItemV2,
  PublicPublisherDetailV1,
} from '@/modules/registry/domain/contracts';
import { PageIntro } from '@/modules/shell/static-ui';

import { PackageDirectory } from './PackageDirectory';
import { PublisherIdentity } from './PublisherIdentity';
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
    <div className="l-container l-stack l-stack--lg">
      <PageIntro
        title={publisher.currentDisplayName}
        description="该作者在创意工坊公开发布的作品。"
      />
      <section className="c-panel c-pub-profile" aria-label="发布者资料">
        <PublisherIdentity publisher={publisher} linked={false} />
        <code className="c-pub-profile__id">{publisher.publisherId}</code>
      </section>
      <section className="l-stack" aria-labelledby="publisher-packages-title">
        <div className="c-pub-list-head">
          <h2 id="publisher-packages-title" tabIndex={-1}>公开作品</h2>
          <span className="c-pub-list-head__count">{packages.length} 项</span>
        </div>
        <PackageDirectory
          items={packages}
          emptyTitle="该作者还没有公开发布的作品"
          emptyDescription="通过审核并完成发布的版本会出现在这里。"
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
