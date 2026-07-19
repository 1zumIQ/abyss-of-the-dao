import Link from 'next/link';

import {
  workshopDirectoryPath,
  type PublicDirectoryQuery,
} from '@/modules/registry/domain';

export interface DirectoryPaginationProps {
  query: PublicDirectoryQuery;
  nextCursor: string | null;
}

export function DirectoryPagination({
  query,
  nextCursor,
}: DirectoryPaginationProps) {
  if (!nextCursor) return null;

  return (
    <nav className="c-directory-pagination" aria-label="公开目录分页">
      <Link
        className="c-registry-action c-registry-action--large c-registry-action--outline"
        href={workshopDirectoryPath({ ...query, cursor: nextCursor })}
      >
        查看更多内容
      </Link>
    </nav>
  );
}
