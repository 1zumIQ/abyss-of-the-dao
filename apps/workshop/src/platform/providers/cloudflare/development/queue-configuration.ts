import 'server-only';

/** The Preview Queue account and token local development sends with; an absent one stays empty, which the client refuses. */
export function readDevelopmentQueueConfiguration() {
  return {
    accountId: process.env.DAOYUAN_WORKSHOP_DEVELOPMENT_QUEUE_ACCOUNT_ID ?? '',
    apiToken: process.env.DAOYUAN_WORKSHOP_DEVELOPMENT_QUEUE_API_TOKEN ?? '',
  };
}
