import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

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
    legacyInternalRoutePathStorageSchema,
    createEnvelopeSchema(INTERNAL_ROUTE_PATH_STORAGE_SCHEMA_VERSION, internalRoutePathSchema),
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

export function buildModalRoutePushPath(path: string): import('next').Route {
  return cleanModalRoutePath(path) as import('next').Route;
}

export function resolveModalRoute(path: string): {
  href: import('next').Route;
  displayPath?: import('next').Route;
} {
  return { href: buildModalRoutePushPath(path) };
}
