import type { VersionDefinitions } from './card-identity';
import { VERSION_DEFINITIONS } from './definitions';

export type CatalogVersionRegistration = VersionDefinitions['catalog'][number];

// Its inferred type keeps each key/core relation, so publishing a subset cannot widen its cores.
export const CATALOG_VERSION_REGISTRY = VERSION_DEFINITIONS.catalog satisfies readonly CatalogVersionRegistration[];

export type RegisteredVersionKey = (typeof CATALOG_VERSION_REGISTRY)[number]['key'];
export type ConcreteVersionKey = RegisteredVersionKey;

export const REGISTERED_VERSION_KEYS = Object.freeze(
  CATALOG_VERSION_REGISTRY.map(({ key }) => key),
);

const REGISTRY_BY_KEY = new Map(
  CATALOG_VERSION_REGISTRY.map((registration) => [registration.key, registration]),
);

export function isRegisteredVersionKey(value: unknown): value is RegisteredVersionKey {
  return typeof value === 'string' && REGISTRY_BY_KEY.has(value as RegisteredVersionKey);
}

export function normalizeRegisteredVersionKey(value: unknown): RegisteredVersionKey | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase();
  return isRegisteredVersionKey(normalized) ? normalized : undefined;
}

export function getCatalogVersionRegistration(version: RegisteredVersionKey) {
  const registration = REGISTRY_BY_KEY.get(version);
  if (!registration) throw new Error(`Unknown Catalog version: ${version}`);
  return registration;
}

export const VERSION_LABELS = Object.freeze(Object.fromEntries(
  CATALOG_VERSION_REGISTRY.map(({ key, label }) => [key, label]),
)) as Readonly<Record<RegisteredVersionKey, string>>;
