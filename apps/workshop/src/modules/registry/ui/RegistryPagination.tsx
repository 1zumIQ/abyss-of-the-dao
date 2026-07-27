import type { Route } from 'next';
import Link from 'next/link';

export interface RegistryPaginationProps {
  ariaLabel: string;
  href: Route | null;
}

/**
 * Browser-safe keyset pagination markup. The owning client page observes the
 * annotated link to restore focus after navigation; the link remains complete
 * and usable in the server-rendered, no-JavaScript fallback.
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
