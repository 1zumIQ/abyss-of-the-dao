import type { CharacterImageSize } from '@/modules/catalog/character/domain';
import type { LoreRecord } from '@/modules/catalog/lore/domain';
import type { VersionKey } from '@/modules/catalog/versioning';

export {
  resolveModalCharacterSequence,
  type ModalCharacterSequenceEntry,
  type ResolvedModalCharacterSequence,
} from './character-sequence';
export {
  buildModalRoutePushPath,
  cleanModalRoutePath,
  parseModalRoutePath,
  resolveModalRoute,
  type ModalRoutePathParts,
} from './route-path';

export type ModalImageSize = CharacterImageSize;

export type CharacterModalTarget = {
  kind: 'character';
  version: VersionKey;
  name: string;
};

export type LoreModalTarget = {
  kind: 'lore';
  version: VersionKey;
  entry: Pick<LoreRecord, 'id' | 'category' | 'title'>;
};

export type RouteModalTarget = CharacterModalTarget | LoreModalTarget;

export type ScopedModalRouteTarget = {
  href: import('next').Route;
  displayPath?: import('next').Route;
};

export type ModalRouteResolver = (path: string) => ScopedModalRouteTarget;

export type ModalRoutePrefetchTarget = {
  href: import('next').Route;
  dedupeKey: string;
};

export type ModalSurfaceRouteAdapter = {
  resolveHref: (canonicalPath: string) => import('next').Route;
  onClose?: () => void;
};
