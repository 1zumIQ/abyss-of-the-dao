'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ComponentProps } from 'react';

type ChangelogCharacterLinkProps = Omit<ComponentProps<typeof Link>, 'href' | 'as' | 'onNavigate' | 'prefetch'> & {
  href: import('next').Route;
  as: import('next').Route;
};

export function ChangelogCharacterLink({
  href: modalHref,
  as: canonicalHref,
  scroll = false,
  ...props
}: ChangelogCharacterLinkProps) {
  const router = useRouter();

  return (
    <Link
      {...props}
      href={canonicalHref}
      prefetch={false}
      scroll={scroll}
      onNavigate={(event) => {
        event.preventDefault();
        router.push(modalHref, { scroll });
      }}
    />
  );
}
