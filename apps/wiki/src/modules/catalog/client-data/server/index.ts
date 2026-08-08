import 'server-only';

export {
  createWikiCatalogProjectionResource,
  createWikiCatalogProjectionResponse,
  type WikiCatalogProjectionResource,
} from './projection-resource';
export {
  getAllMaterializedModalCatalogAssets,
  getAllModalCharacterAssetRouteParams,
  resolveModalCharacterAssetData,
  type MaterializedModalCatalogAsset,
  type ResolvedModalCharacterAssetData,
} from './modal-assets';
