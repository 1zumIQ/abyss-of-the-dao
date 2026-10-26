import type { useRouter } from 'next/navigation';
import { resolveModalRoutePrefetchHref } from '@/features/modal/navigation/route-history';

export function prefetchFullModalRoute(
  router: Pick<ReturnType<typeof useRouter>, 'prefetch'>,
  href: string,
) {
  // Next's generated public router type omits full-prefetch options.
  (router.prefetch as (href: string, options: { kind: 'full' }) => void)(
    resolveModalRoutePrefetchHref(href),
    { kind: 'full' },
  );
}
