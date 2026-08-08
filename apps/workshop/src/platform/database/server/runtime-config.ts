import 'server-only';

import {
  resolveWorkshopProviderDatabaseConfig,
} from '#workshop/provider/database-config';
import type { WorkshopRuntimeDatabaseConfig } from '@/platform/database/contract';

export {
  WorkshopDatabaseConfigurationError,
  type WorkshopDatabaseConfigurationVariable,
  type WorkshopDatabaseEnvironment,
  type WorkshopRuntimeDatabaseConfig,
} from '@/platform/database/contract';

export function resolveWorkshopRuntimeDatabaseConfig(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopRuntimeDatabaseConfig {
  return resolveWorkshopProviderDatabaseConfig(environment);
}
