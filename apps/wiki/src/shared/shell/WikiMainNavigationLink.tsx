'use client';

import { cn } from '@daoyuan/ui/cn';
import {
  IntentPrefetchLink,
  type IntentPrefetchLinkProps,
} from '@daoyuan/ui/intent-prefetch-link';
import { useLinkStatus } from 'next/link';
import {
  useEffect,
  useState,
} from 'react';

type WikiMainNavigationLinkProps<RouteType extends string = string> = Omit<
  IntentPrefetchLinkProps<RouteType>,
  'aria-busy' | 'prefetch' | 'prefetchMode'
>;

function PendingMarker({
  onPendingChange,
}: {
  onPendingChange: (pending: boolean) => void;
}) {
  const { pending } = useLinkStatus();

  useEffect(() => {
    onPendingChange(pending);
  }, [onPendingChange, pending]);

  return (
    <span
      aria-hidden="true"
      className="c-wiki-main-navigation-link__pending-marker"
      data-pending={pending ? 'true' : undefined}
    />
  );
}

export function WikiMainNavigationLink<RouteType extends string = string>({
  children,
  className,
  ...props
}: WikiMainNavigationLinkProps<RouteType>) {
  const [pending, setPending] = useState(false);

  return (
    <IntentPrefetchLink<RouteType>
      {...props}
      aria-busy={pending ? 'true' : undefined}
      className={cn('c-wiki-main-navigation-link', className)}
      prefetchMode="full"
    >
      {children}
      <PendingMarker onPendingChange={setPending} />
    </IntentPrefetchLink>
  );
}
