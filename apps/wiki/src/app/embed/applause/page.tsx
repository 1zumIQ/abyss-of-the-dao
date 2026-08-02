import { ApplauseCoreBoundary } from '@/modules/catalog/applause/client/ApplauseCoreBoundary';
import { ApplauseEmbedClient } from '@/modules/catalog/applause/embed';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/catalog/versioning';

export default function ApplauseEmbedPage() {
  return (
    <ApplauseCoreBoundary publishedVersionKeys={PUBLISHED_VERSION_KEYS}>
      <ApplauseEmbedClient publishedVersionKeys={PUBLISHED_VERSION_KEYS} />
    </ApplauseCoreBoundary>
  );
}
