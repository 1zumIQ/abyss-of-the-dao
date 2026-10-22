import type { LoreRecord } from '@daoyuan/catalog/lore/domain';
import type { VersionKey } from '@daoyuan/catalog/versioning';

export {
  resolveModalCharacterSequence,
  type ModalCharacterSequenceEntry,
} from './character-sequence';
export {
  cleanModalRoutePath,
  decodeInternalRoutePath,
  internalRoutePathSchema,
  internalRoutePathStorageCodec,
  parseModalRoutePath,
  resolveModalRoute,
} from './route-path';

type CharacterModalTarget = {
  kind: 'character';
  version: VersionKey;
  name: string;
};

type LoreModalTarget = {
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

export type ModalSurfaceRouteAdapter = {
  resolveRoute: ModalRouteResolver;
  onClose?: () => void;
};
