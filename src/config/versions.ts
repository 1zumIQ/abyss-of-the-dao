export const CONCRETE_VERSION_KEYS = ['v49', 'v50', 'v51'] as const;
export type VersionKey = (typeof CONCRETE_VERSION_KEYS)[number];
export type ConcreteVersionKey = VersionKey;

export const VERSION_KEYS = CONCRETE_VERSION_KEYS;
export const VERSION_SELECTOR_ORDER = ['v51', 'v50', 'v49'] as const satisfies readonly VersionKey[];
export const LATEST_CONCRETE_VERSION: VersionKey = 'v51';
export const DEFAULT_VERSION_KEY: VersionKey = LATEST_CONCRETE_VERSION;
export const LEGACY_SHARE_VERSION_KEY: VersionKey = 'v51';

export const VERSION_LABELS = {
  v49: '4.9',
  v50: '5.0',
  v51: '5.1',
} as const satisfies Record<VersionKey, string>;

export function normalizeVersionKey(value: unknown): VersionKey | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase();
  return VERSION_KEYS.includes(normalized as VersionKey) ? (normalized as VersionKey) : undefined;
}

export function versionKeyOrDefault(value: unknown, fallback: VersionKey = DEFAULT_VERSION_KEY): VersionKey {
  return normalizeVersionKey(value) ?? fallback;
}

export function isConcreteVersionKey(value: VersionKey): value is ConcreteVersionKey {
  return CONCRETE_VERSION_KEYS.includes(value);
}

export function resolveConcreteVersionKey(version: VersionKey): ConcreteVersionKey {
  return version;
}

export function dataPathForVersion(version: VersionKey): `data/${VersionKey}.json` {
  return `data/${version}.json`;
}
