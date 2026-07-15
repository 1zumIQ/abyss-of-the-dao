import type { VersionKey } from '@/modules/catalog/versioning';
import type { CharacterRecord } from '@/modules/catalog/character/domain';
import type { LoreRecord } from '@/modules/catalog/lore/domain';
import { routeModalTargetPath, type RouteModalTarget } from './modalRouteTargets';

export type ModalTermLink = {
  terms: readonly string[];
  href: string;
  target?: RouteModalTarget;
};

export type CharacterTermLinkSource = Pick<CharacterRecord, 'name' | 'aliases'>;
export type LoreTermLinkSource = Pick<LoreRecord, 'id' | 'category' | 'title' | 'keys'>;

export function buildCharacterModalTermLinks(
  version: VersionKey,
  characters: readonly CharacterTermLinkSource[],
): ModalTermLink[] {
  return characters.map((character) => {
    const target: RouteModalTarget = {
      kind: 'character',
      version,
      name: character.name,
    };

    return {
      terms: [character.name, ...character.aliases].filter(Boolean),
      href: routeModalTargetPath(target),
      target,
    };
  });
}

export function buildLoreModalTermLinks(
  version: VersionKey,
  entries: readonly LoreTermLinkSource[],
): ModalTermLink[] {
  return entries.map((entry) => {
    const target: RouteModalTarget = {
      kind: 'lore',
      version,
      entry,
    };

    return {
      terms: [entry.title, ...entry.keys].filter(Boolean),
      href: routeModalTargetPath(target),
      target,
    };
  });
}
