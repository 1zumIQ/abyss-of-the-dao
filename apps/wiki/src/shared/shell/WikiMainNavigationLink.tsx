'use client';

import { cn } from '@daoyuan/ui/cn';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import { useLinkStatus } from 'next/link';
import {
  useEffect,
  useState,
  type ComponentPropsWithoutRef,
} from 'react';

type WikiMainNavigationLinkProps = Omit<
  ComponentPropsWithoutRef<typeof IntentPrefetchLink>,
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

export function WikiMainNavigationLink({
  children,
  className,
  ...props
}: WikiMainNavigationLinkProps) {
  const [pending, setPending] = useState(false);

  return (
    <IntentPrefetchLink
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
