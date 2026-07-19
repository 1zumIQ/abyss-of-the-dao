import Link from 'next/link';

import { publisherDirectoryPath } from '@/modules/registry/domain';

export interface PublisherPaginationProps {
  publisherId: string;
  nextCursor: string | null;
}

export function PublisherPagination({
  publisherId,
  nextCursor,
}: PublisherPaginationProps) {
  if (!nextCursor) return null;

  return (
    <nav className="c-directory-pagination" aria-label="发布者作品分页">
      <Link
        className="c-registry-action c-registry-action--large c-registry-action--outline"
        href={publisherDirectoryPath(publisherId, nextCursor)}
      >
        查看更多作品
      </Link>
    </nav>
  );
}
