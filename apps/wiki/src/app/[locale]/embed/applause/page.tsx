import { ApplauseCoreBoundary } from '@daoyuan/applause/client/core-boundary';
import { ApplauseEmbedClient } from '@/modules/catalog/applause/embed';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';

export const dynamic = 'force-static';
export const revalidate = false;

export default function ApplauseEmbedPage() {
  return (
    <ApplauseCoreBoundary>
      <ApplauseEmbedClient publishedVersionKeys={PUBLISHED_VERSION_KEYS} />
    </ApplauseCoreBoundary>
  );
}
