import 'server-only';

/** The Cron triggers of both environments in `wrangler.jsonc`, whose topology test compares the two. */
export const RECONCILIATION_CRON = '*/10 * * * *';
export const MAINTENANCE_CRON = '10 */2 * * *';
