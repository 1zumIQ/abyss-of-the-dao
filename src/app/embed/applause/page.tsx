import { ApplauseCoreBoundary } from '@/modules/catalog/applause/client';
import { ApplauseEmbedClient } from '@/modules/catalog/applause/embed';
import { PUBLISHED_VERSION_KEYS } from '@/modules/catalog/versioning';

export default function ApplauseEmbedPage() {
  return (
    <ApplauseCoreBoundary publishedVersionKeys={PUBLISHED_VERSION_KEYS}>
      <ApplauseEmbedClient publishedVersionKeys={PUBLISHED_VERSION_KEYS} />
    </ApplauseCoreBoundary>
  );
}
