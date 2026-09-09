import { VERSION_DEFINITIONS } from './definitions';
import { cardSourceFile } from './card-source';

export type CatalogVersionRegistration = {
  key: string;
  label: string;
  coreVersion: string;
  /** Path relative to the Catalog Data package, within data/cards. */
  sourceFile: string;
};

type RegisteredCatalogDefinition = (typeof VERSION_DEFINITIONS.catalog)[number];
// Preserve each key/core relation so publishing a subset cannot widen its cores.
type DerivedCatalogRegistration = RegisteredCatalogDefinition & Readonly<{ sourceFile: string }>;

export const CATALOG_VERSION_REGISTRY: readonly DerivedCatalogRegistration[] = Object.freeze(
  VERSION_DEFINITIONS.catalog.map((registration) => ({
    ...registration,
    sourceFile: cardSourceFile(registration.coreVersion),
  })),
) satisfies readonly CatalogVersionRegistration[];

export type RegisteredVersionKey = (typeof CATALOG_VERSION_REGISTRY)[number]['key'];
export type RegisteredCoreVersion = (typeof CATALOG_VERSION_REGISTRY)[number]['coreVersion'];
export type ConcreteVersionKey = RegisteredVersionKey;

export const REGISTERED_VERSION_KEYS = Object.freeze(
  CATALOG_VERSION_REGISTRY.map(({ key }) => key),
) as readonly RegisteredVersionKey[];

/** Compatibility name for build-time consumers. Prefer REGISTERED_VERSION_KEYS. */
export const CONCRETE_VERSION_KEYS = REGISTERED_VERSION_KEYS;

const REGISTRY_BY_KEY = new Map(
  CATALOG_VERSION_REGISTRY.map((registration) => [registration.key, registration]),
);
const REGISTRY_KEY_BY_CORE_VERSION = new Map<RegisteredCoreVersion, RegisteredVersionKey>(
  CATALOG_VERSION_REGISTRY.map(({ key, coreVersion }) => [coreVersion, key]),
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

/** Looks up only an exact registered core version without normalization or a default. */
export function getRegisteredVersionKeyByCoreVersion(
  coreVersion: unknown,
): RegisteredVersionKey | undefined {
  return typeof coreVersion === 'string'
    ? REGISTRY_KEY_BY_CORE_VERSION.get(coreVersion as RegisteredCoreVersion)
    : undefined;
}

export const VERSION_LABELS = Object.freeze(Object.fromEntries(
  CATALOG_VERSION_REGISTRY.map(({ key, label }) => [key, label]),
)) as Readonly<Record<RegisteredVersionKey, string>>;
