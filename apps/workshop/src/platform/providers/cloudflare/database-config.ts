import 'server-only';

import {
  resolveWorkshopDatabaseEnvironment,
  type WorkshopRuntimeDatabaseConfig,
} from '@daoyuan/database/workshop/contract';

export function resolveWorkshopProviderDatabaseConfig(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopRuntimeDatabaseConfig {
  return Object.freeze({
    environment: resolveWorkshopDatabaseEnvironment(environment),
  });
}
