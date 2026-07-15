import type {
  ConcreteVersionKey,
  VersionKey,
} from '@/modules/catalog/versioning';

export type CharacterRouteParams = {
  version: VersionKey;
  name: string;
};

export function characterPath<Version extends ConcreteVersionKey>(
  version: Version,
  name: string,
): `/${Version}/characters/${string}` {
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
