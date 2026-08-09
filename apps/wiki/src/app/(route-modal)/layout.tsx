import type { ReactNode } from 'react';

/**
 * Owns the parallel modal slot only for routes that expose route-driven
 * modals. Keeping this boundary below the root layout prevents unrelated Wiki
 * navigation from inheriting a mounted-slot RSC variant.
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
      {modal}
    </>
  );
}
