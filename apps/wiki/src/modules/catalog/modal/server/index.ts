import 'server-only';

export {
  getAllModalCharacterAssetParams,
  getModalCharacterAssetRouteData,
  resolveModalCharacterAssetPage,
  type ModalCharacterAssetPageParams,
  type ModalCharacterAssetPageResolution,
  type ModalCharacterAssetRouteData,
} from './asset-route';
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
  resolveModalLorePage,
  type ModalCharacterPageParams,
  type ModalCharacterPageResolution,
  type ModalLorePageParams,
  type ModalLorePageResolution,
} from './route-resolution';
