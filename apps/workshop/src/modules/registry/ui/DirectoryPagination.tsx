'use client';

import {
  workshopDirectoryPath,
} from '@/modules/registry/domain/presentation';
import { useDirectoryQueryState } from '@/modules/registry/ui/client/use-directory-query-state';
import { RegistryPagination } from './RegistryPagination';

export interface DirectoryPaginationProps {
  nextCursor: string | null;
}

export function DirectoryPagination({
  nextCursor,
}: DirectoryPaginationProps) {
  const { query } = useDirectoryQueryState();
  return (
    <RegistryPagination
      ariaLabel="公开目录分页"
      href={nextCursor
        ? workshopDirectoryPath({ ...query, cursor: nextCursor })
        : null}
    />
  );
}
