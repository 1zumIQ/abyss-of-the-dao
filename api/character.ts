export { characterImageFor } from '../shared/character';
export type { CharacterConcreteVersion, CharacterVersion } from '../shared/character';
export {
  CONCRETE_VERSION_KEYS,
  DEFAULT_VERSION_KEY,
  LATEST_CONCRETE_VERSION,
  LATEST_VERSION_KEY,
  LEGACY_SHARE_VERSION_KEY,
  VERSION_KEYS,
  VERSION_LABELS,
  dataPathForVersion,
  isConcreteVersionKey,
  normalizeVersionKey,
  resolveConcreteVersionKey,
  versionKeyOrDefault,
} from '../shared/version';
export type { ConcreteVersionKey, LatestVersionKey, VersionKey } from '../shared/version';
