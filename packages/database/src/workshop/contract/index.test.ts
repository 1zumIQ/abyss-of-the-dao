import { describe, expect, it } from 'vitest';

import { resolveWorkshopDatabaseEnvironment, WorkshopDatabaseConfigurationError } from './index';

describe('Workshop database environment', () => {
  it.each([undefined, 'development', 'preview'] as const)(
    'uses only Preview for DAOYUAN_ENVIRONMENT=%s',
    (runtimeEnvironment) => {
      expect(resolveWorkshopDatabaseEnvironment({
        DAOYUAN_ENVIRONMENT: runtimeEnvironment,
      })).toBe('preview');
    },
  );

  it('uses Production only when DAOYUAN_ENVIRONMENT is exactly production', () => {
    expect(resolveWorkshopDatabaseEnvironment({
      DAOYUAN_ENVIRONMENT: 'production',
    })).toBe('production');
  });

  it.each(['staging', 'Production'])(
    'fails closed for DAOYUAN_ENVIRONMENT=%s without choosing an environment',
    (runtimeEnvironment) => {
      expect(() => resolveWorkshopDatabaseEnvironment({
        DAOYUAN_ENVIRONMENT: runtimeEnvironment,
      })).toThrow(WorkshopDatabaseConfigurationError);
    },
  );
});
