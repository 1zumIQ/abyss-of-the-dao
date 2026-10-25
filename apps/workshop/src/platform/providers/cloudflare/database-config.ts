import 'server-only';

import {
  resolveWorkshopDeploymentEnvironment,
} from './runtime-environment';
import {
  WorkshopDatabaseConfigurationError,
  type WorkshopRuntimeDatabaseConfig,
} from '@daoyuan/database/workshop/contract';

export function resolveWorkshopProviderDatabaseConfig(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopRuntimeDatabaseConfig {
  try {
    return Object.freeze({
      environment: resolveWorkshopDeploymentEnvironment(environment),
    });
  } catch {
    throw new WorkshopDatabaseConfigurationError('preview', 'WORKSHOP_DATABASE');
  }
}
