import type {
  PublicPackageListItemV1,
  PublicPublisherDetailV1,
} from '@/modules/registry/domain';
import { PageIntro } from '@/modules/shell/static-ui';

import { PackageDirectory } from './PackageDirectory';
import { PublisherIdentity } from './PublisherIdentity';
import { PublisherPagination } from './PublisherPagination';

export interface PublisherProfileProps {
  publisher: PublicPublisherDetailV1;
  packages: readonly PublicPackageListItemV1[];
  nextCursor?: string | null;
}

export function PublisherProfile({
  publisher,
  packages,
  nextCursor = null,
}: PublisherProfileProps) {
  return (
    <div className="c-publisher-page">
      <PageIntro
        eyebrow="Community publisher"
        title={publisher.currentDisplayName}
        description="查看这位作者已经通过审核并完成正式发布的社区 MOD。"
      />
      <section className="c-publisher-profile" aria-label="发布者资料">
        <PublisherIdentity publisher={publisher} linked={false} />
        <code>{publisher.publisherId}</code>
      </section>
      <div className="c-section-heading c-section-heading--publisher">
        <div>
          <p>Published packages</p>
          <h2>公开作品</h2>
        </div>
      </div>
      <PackageDirectory items={packages} />
      <PublisherPagination
        publisherId={publisher.publisherId}
        nextCursor={nextCursor}
      />
    </div>
  );
}
