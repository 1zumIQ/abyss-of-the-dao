import type { AnchorHTMLAttributes } from 'react';

function action(label: string) {
  window.dispatchEvent(new CustomEvent('fixture-action', { detail: label }));
}

export default function FixtureLink({ href, children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a {...props} href={href} onClick={(event) => { event.preventDefault(); action(`Navigate: ${href}`); }}>{children}</a>;
}

const router = {
  back: () => action('Back'), forward: () => action('Forward'), refresh: () => action('Refresh'),
  push: (href: string) => action(`Navigate: ${href}`), replace: (href: string) => action(`Replace: ${href}`),
  prefetch: () => Promise.resolve(),
};
export function useRouter() { return router; }
export function usePathname() { return '/workshop/error-fixture'; }
export function notFound(): never { throw new Error('Use the fixture not-found scenario to preview missing content.'); }
