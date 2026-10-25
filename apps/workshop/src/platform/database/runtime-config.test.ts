import { describe, expect, it } from 'vitest';

import { WorkshopDatabaseConfigurationError } from '@daoyuan/database/workshop/contract';

import { resolveWorkshopRuntimeDatabaseConfig } from './index';

describe('Workshop runtime database config', () => {
  it.each([undefined, 'development', 'preview'] as const)(
    'uses only Preview for DAOYUAN_ENVIRONMENT=%s',
    (runtimeEnvironment) => {
      expect(resolveWorkshopRuntimeDatabaseConfig({
        DAOYUAN_ENVIRONMENT: runtimeEnvironment,
      })).toEqual({ environment: 'preview' });
    },
  );

  it('uses Production only when DAOYUAN_ENVIRONMENT is exactly production', () => {
    expect(resolveWorkshopRuntimeDatabaseConfig({
      DAOYUAN_ENVIRONMENT: 'production',
    })).toEqual({ environment: 'production' });
  });

  it.each(['staging', 'Production'])(
    'fails closed for DAOYUAN_ENVIRONMENT=%s without choosing an environment',
    (runtimeEnvironment) => {
      expect(() => resolveWorkshopRuntimeDatabaseConfig({
        DAOYUAN_ENVIRONMENT: runtimeEnvironment,
      })).toThrow(WorkshopDatabaseConfigurationError);
    },
  );
});
