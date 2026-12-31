import type { ReactNode } from 'react';
import { RouteModalOpeningView } from '@/features/modal/RouteModalOpeningView';

/**
 * Owns the parallel modal slot only for routes that expose route-driven
 * modals. Keeping this boundary below the root layout prevents unrelated Wiki
 * navigation from inheriting a mounted-slot RSC variant. The opening view
 * renders here, not in a page's own layout: the `/modal/**` transport drops
 * the layouts below this one when it commits.
 */
export default function RouteModalSurfaceLayout({
  children,
  modal,
}: {
  children: ReactNode;
  modal: ReactNode;
}) {
  return (
    <>
      {children}
      <RouteModalOpeningView>{modal}</RouteModalOpeningView>
    </>
  );
}
