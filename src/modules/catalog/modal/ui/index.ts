'use client';

export {
  CharacterModalShell,
  MissingCharacterModalShell,
  cleanModalRoutePath,
} from '../character/CharacterModalShell';
export { LoreModalShell } from '../lore/LoreModalShell';
export { ModalCharacterRouteView, ModalLoreRouteView } from './ModalRouteViews';
export { RouteModalCoordinatorProvider } from './RouteModalCoordinatorProvider';
export { EmbedWikiLink } from './EmbedWikiLink';
export {
  resolveModalSurface,
  type ModalSurfaceDefinition,
  type ModalSurfaceName,
  type ModalSurfacePolicy,
} from './modal-surface';
export type { ModalSurfaceRouteAdapter } from '@/modules/catalog/modal/contracts';
