import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { workshopMigrationsFolder } from './migration-contract';

/**
 * drizzle-kit configuration of the Workshop schema and its migration history.
 * Operator configurations may extend this from another workspace. drizzle-kit
 * check prefixes snapshot paths with './', so its output must be cwd-relative.
 */
export const workshopDrizzleSchemaConfig = Object.freeze({
  dialect: 'postgresql' as const,
  schema: fileURLToPath(new URL('../../src/workshop/schema/index.ts', import.meta.url)),
  out: relative(process.cwd(), workshopMigrationsFolder),
  strict: true,
  verbose: true,
  migrations: {
    table: '__workshop_migrations',
    schema: 'drizzle',
    prefix: 'timestamp' as const,
  },
});
