import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

const ROUTE_CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/u;

export const internalRoutePathSchema = z.string()
  .min(1)
  .max(8192)
  .refine((path) => path.startsWith('/') && !path.startsWith('//'), 'Expected an internal route path')
  .refine((path) => !path.includes('\\'), 'Backslashes are not allowed in route paths')
  .refine((path) => !ROUTE_CONTROL_CHARACTERS.test(path), 'Control characters are not allowed');

export const INTERNAL_ROUTE_PATH_STORAGE_SCHEMA_VERSION = 1 as const;

const legacyInternalRoutePathStorageSchema = internalRoutePathSchema.transform((data) => ({
  schemaVersion: 0 as const,
  data,
}));

export const internalRoutePathStorageCodec = createVersionedEnvelopeCodec({
  schemaVersion: INTERNAL_ROUTE_PATH_STORAGE_SCHEMA_VERSION,
  dataSchema: internalRoutePathSchema,
  persistedSchema: z.union([
    createEnvelopeSchema(INTERNAL_ROUTE_PATH_STORAGE_SCHEMA_VERSION, internalRoutePathSchema),
    legacyInternalRoutePathStorageSchema,
  ]),
  migrate: (persisted) => persisted.data,
});

export function decodeInternalRoutePath(value: unknown): string | undefined {
  const result = internalRoutePathSchema.safeParse(value);
  return result.success ? result.data : undefined;
}

export type ModalRoutePathParts = {
  pathname: string;
  search: string;
  hash: string;
};

export function parseModalRoutePath(path: string): ModalRoutePathParts {
  const hashIndex = path.indexOf('#');
  const hash = hashIndex === -1 ? '' : path.slice(hashIndex);
  const pathWithSearch = hashIndex === -1 ? path : path.slice(0, hashIndex);
  const queryIndex = pathWithSearch.indexOf('?');

  return {
    pathname: queryIndex === -1 ? pathWithSearch : pathWithSearch.slice(0, queryIndex),
    search: queryIndex === -1 ? '' : pathWithSearch.slice(queryIndex + 1),
    hash,
  };
}

export function cleanModalRoutePath(path: string): string {
  const { pathname, hash } = parseModalRoutePath(path);
  return `${pathname}${hash}`;
}

function cleanOptionalModalRoutePath(path: string | null | undefined): string | undefined {
  return path ? cleanModalRoutePath(path) : undefined;
}

/**
 * Whether two paths name the same modal route. A stored display path keeps its
 * query (`?portrait=`), which selects a view of the route and never another route.
 */
export function isSameModalRoute(left: string | null | undefined, right: string | null | undefined): boolean {
  const route = cleanOptionalModalRoutePath(left);
  return route !== undefined && route === cleanOptionalModalRoutePath(right);
}

export function buildActiveModalRoutePathSet(...paths: Array<string | null | undefined>): Set<string> {
  return new Set(paths.map(cleanOptionalModalRoutePath).filter((path): path is string => Boolean(path)));
}

export function modalRoutePathSetHas(paths: ReadonlySet<string>, path: string | null | undefined): boolean {
  const cleanPath = cleanOptionalModalRoutePath(path);
  return Boolean(cleanPath && paths.has(cleanPath));
}

/** The address bar's route with its fragment; empty on the server. */
export function currentModalAddress(): string {
  if (typeof window === 'undefined') return '';
  return cleanModalRoutePath(`${window.location.pathname}${window.location.search}${window.location.hash}`);
}

export const MODAL_ROUTE_NAVIGATION_OPTIONS = { scroll: false } as const;

function buildModalRoutePushPath(path: string): import('next').Route {
  return cleanModalRoutePath(path) as import('next').Route;
}

export function resolveModalRoute(path: string): {
  href: import('next').Route;
  displayPath?: import('next').Route;
} {
  return { href: buildModalRoutePushPath(path) };
}
