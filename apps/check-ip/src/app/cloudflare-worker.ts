import handler from 'vinext/server/fetch-handler';

export default {
  async fetch(request, environment, context) {
    return handler.fetch(request, environment, context);
  },
} satisfies ExportedHandler<CloudflareEnv>;
