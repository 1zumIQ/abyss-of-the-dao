'use client';

import { cn } from '@daoyuan/ui/cn';
import Link, { useLinkStatus } from 'next/link';
import {
  useEffect,
  useState,
  type ComponentPropsWithoutRef,
} from 'react';

type WikiMainNavigationLinkProps = Omit<
  ComponentPropsWithoutRef<typeof Link>,
  'aria-busy' | 'prefetch'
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
    <Link
      {...props}
      aria-busy={pending ? 'true' : undefined}
      className={cn('c-wiki-main-navigation-link', className)}
      prefetch={true}
    >
      {children}
      <PendingMarker onPendingChange={setPending} />
    </Link>
  );
}
