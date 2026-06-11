export const CONCRETE_VERSION_KEYS = ['v49', 'v50', 'v51'] as const;
export type ConcreteVersionKey = (typeof CONCRETE_VERSION_KEYS)[number];

export const LATEST_VERSION_KEY = 'latest' as const;
export type LatestVersionKey = typeof LATEST_VERSION_KEY;
export type VersionKey = ConcreteVersionKey | LatestVersionKey;

export const VERSION_KEYS = ['v49', 'v50', 'v51', LATEST_VERSION_KEY] as const satisfies readonly VersionKey[];
export const VERSION_SELECTOR_ORDER = [LATEST_VERSION_KEY, 'v51', 'v50', 'v49'] as const satisfies readonly VersionKey[];
export const LATEST_CONCRETE_VERSION: ConcreteVersionKey = 'v51';
export const DEFAULT_VERSION_KEY: VersionKey = LATEST_VERSION_KEY;
export const LEGACY_SHARE_VERSION_KEY: ConcreteVersionKey = 'v51';

export const VERSION_LABELS = {
  latest: '最新',
  v51: '5.1',
  v50: '5.0',
  v49: '4.9',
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
  return CONCRETE_VERSION_KEYS.includes(value as ConcreteVersionKey);
}

export function resolveConcreteVersionKey(version: VersionKey): ConcreteVersionKey {
  return version === LATEST_VERSION_KEY ? LATEST_CONCRETE_VERSION : version;
}

export function dataPathForVersion(version: VersionKey): 'data.json' | `data/${ConcreteVersionKey}.json` {
  return version === LATEST_VERSION_KEY ? 'data.json' : `data/${version}.json`;
}
