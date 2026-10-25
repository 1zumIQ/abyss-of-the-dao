import { fileURLToPath } from 'node:url';

/**
 * drizzle-kit configuration of the Workshop schema and its migration history.
 * Paths are absolute so operator configurations outside this package can
 * extend it with their own connection credentials.
 */
export const workshopDrizzleSchemaConfig = Object.freeze({
  dialect: 'postgresql' as const,
  schema: fileURLToPath(new URL('../../src/workshop/schema/index.ts', import.meta.url)),
  out: fileURLToPath(new URL('../../migrations/workshop', import.meta.url)),
  strict: true,
  verbose: true,
  migrations: {
    table: '__workshop_migrations',
    schema: 'drizzle',
    prefix: 'timestamp' as const,
  },
});
