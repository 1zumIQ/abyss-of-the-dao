import type { Route } from 'next';

type LocalizedRoute<Path extends `/${string}`> = Path extends '/'
  ? '/en'
  : `/en${Path}`;

/** Validate the hidden route while keeping the browser-facing URL unchanged. */
export function publicWikiRoute<const Path extends `/${string}`>(
  path: Path & (Path extends `//${string}` | `/\\${string}` ? never
    : LocalizedRoute<Path> extends Route<LocalizedRoute<Path>> ? Path : never),
): Route {
  // Next discovers the locale-prefixed route; Proxy owns its public alias.
  return path as Route;
}
