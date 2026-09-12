import type { Route } from 'next';
import Link from 'next/link';

export interface RegistryPaginationProps {
  ariaLabel: string;
  href: Route | null;
}

/**
 * Browser-safe keyset pagination markup. The owning client page observes the
 * annotated link to restore focus after navigation. A full URL also allows
 * opening the client-owned page position in another tab.
 */
export function RegistryPagination({
  ariaLabel,
  href,
}: RegistryPaginationProps) {
  if (!href) return null;
  return (
    <nav className="c-pub-pagination" aria-label={ariaLabel}>
      <Link
        className="c-button c-button--outline c-button--lg"
        data-registry-pagination-next=""
        href={href}
        rel="next"
      >
        下一页
      </Link>
    </nav>
  );
}
