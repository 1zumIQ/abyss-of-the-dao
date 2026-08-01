import handler from 'vinext/server/fetch-handler';

import {
  handleWikiImageOptimization,
} from '#wiki/provider/image-optimization';
import {
  rejectDirectCatalogSearchAssetRequest,
} from '#wiki/provider/catalog-search';

export default {
  async fetch(request, environment, context) {
    const privateAssetResponse = rejectDirectCatalogSearchAssetRequest(request);
    if (privateAssetResponse) return privateAssetResponse;
    const imageResponse = await handleWikiImageOptimization(request, environment);
    if (imageResponse) return imageResponse;
    return handler.fetch(request, environment, context);
  },
} satisfies ExportedHandler<CloudflareEnv>;
