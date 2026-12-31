import 'server-only';

/** The Cron triggers of both environments in `wrangler.jsonc`, whose topology test compares the two. */
export const RECONCILIATION_CRON = {
  preview: '10,40 * * * *',
  production: '*/10 * * * *',
} as const;
export const MAINTENANCE_CRON = '10 */2 * * *';
