import { responseStoreAdapter } from '@vinext/cloudflare/cache/response-store-adapter';

/**
 * Workers Response Store inside the Workshop Worker. In self-contained mode
 * the adapter appends its Durable Object and entrypoints to the Worker entry,
 * which `wrangler.jsonc` binds beside the entry's own classes.
 */
export const workshopResponseStoreAdapter = responseStoreAdapter({ mode: 'self-contained' });
