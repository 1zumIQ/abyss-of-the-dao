import Link from 'next/link';
import type { ComponentPropsWithoutRef } from 'react';

/** Review routes are private and only load after explicit navigation. */
export function ReviewNavigationLink(
  props: ComponentPropsWithoutRef<typeof Link>,
) {
  return <Link {...props} prefetch={false} />;
}
