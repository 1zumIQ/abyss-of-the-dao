import 'server-only';

export {
  getAllModalCharacterAssetParams,
  getModalCharacterAssetRouteData,
  type ModalCharacterAssetRouteData,
} from './character-asset-projection';
export {
  getAllModalCharacterRouteParams,
  getModalCharacterRouteData,
  type FoundModalCharacterRouteData,
  type MissingModalCharacterRouteData,
  type ModalCharacterLoreLinkEntry,
  type ModalCharacterRouteData,
} from './character-projection';
export {
  getModalLoreRouteData,
  type ModalLoreRouteData,
} from './lore-projection';
export {
  resolveModalCharacterPage,
  resolveModalCharacterAssetPage,
  resolveModalLorePage,
  type ModalCharacterPageParams,
  type ModalCharacterPageResolution,
  type ModalCharacterAssetPageResolution,
  type ModalLorePageParams,
  type ModalLorePageResolution,
} from './route-resolution';
