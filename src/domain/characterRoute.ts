import type { VersionKey } from '../config/versions';

export type CharacterRouteParams = {
  version: VersionKey;
  name: string;
};

export function versionPath(version: VersionKey): `/${VersionKey}` {
  return `/${version}`;
}

export function characterPath(version: VersionKey, name: string): `/${VersionKey}/characters/${string}` {
  return `/${version}/characters/${encodeURIComponent(name)}`;
}

export function decodeCharacterRouteName(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function isCanonicalRouteName(rawName: string, canonicalName: string): boolean {
  return decodeCharacterRouteName(rawName) === canonicalName;
}
