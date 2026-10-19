import type { Route } from 'next';

type LocalizedPageRoute<Path extends string> = Path extends `/workshop${infer Suffix}`
  ? `/workshop/en${Suffix}`
  : never;

type PublicPageRoute<Path extends string> = Path extends
  | '/workshop'
  | `/workshop/${string}`
  | `/workshop?${string}`
  | `/workshop#${string}`
  ? LocalizedPageRoute<Path> extends Route<LocalizedPageRoute<Path>> ? Path : never
  : never;

/** Validate the hidden route with Next's generated types while preserving its public URL. */
export function publicPageRoute<const Path extends string>(
  href: Path & PublicPageRoute<Path>,
): Route {
  // Proxy inserts the locale at request time; links and redirects keep the public path.
  return href as Route;
}
