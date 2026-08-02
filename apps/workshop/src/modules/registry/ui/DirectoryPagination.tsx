import {
  workshopDirectoryPath,
  type PublicDirectoryQuery,
} from '@/modules/registry/domain/presentation';
import { RegistryPagination } from './RegistryPagination';

export interface DirectoryPaginationProps {
  query: PublicDirectoryQuery;
  nextCursor: string | null;
}

export function DirectoryPagination({
  query,
  nextCursor,
}: DirectoryPaginationProps) {
  return (
    <RegistryPagination
      ariaLabel="公开目录分页"
      href={nextCursor
        ? workshopDirectoryPath({ ...query, cursor: nextCursor })
        : null}
    />
  );
}
