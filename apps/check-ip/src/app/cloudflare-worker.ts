import handler from 'vinext/server/fetch-handler';

export default {
  fetch: (request, environment, context) => handler.fetch(request, environment, context),
} satisfies ExportedHandler<CloudflareEnv>;
