import handler from 'vinext/server/fetch-handler';

import {
  handleWikiImageOptimization,
} from '#wiki/provider/image-optimization';

export default {
  async fetch(request, environment, context) {
    const imageResponse = await handleWikiImageOptimization(request, environment);
    if (imageResponse) return imageResponse;
    return handler.fetch(request, environment, context);
  },
} satisfies ExportedHandler<CloudflareEnv>;
