import {
  publisherDirectoryPath,
} from '@/modules/registry/domain/presentation';
import { RegistryPagination } from './RegistryPagination';

export interface PublisherPaginationProps {
  publisherId: string;
  nextCursor: string | null;
}

export function PublisherPagination({
  publisherId,
  nextCursor,
}: PublisherPaginationProps) {
  return (
    <RegistryPagination
      ariaLabel="发布者作品分页"
      href={nextCursor ? publisherDirectoryPath(publisherId, nextCursor) : null}
    />
  );
}
