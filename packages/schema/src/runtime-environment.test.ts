import { describe, expect, it } from 'vitest';

import { resolveRuntimeEnvironment } from '@daoyuan/schema/runtime-environment';

describe('resolveRuntimeEnvironment', () => {
  it.each(['production', 'preview', 'development'] as const)('reads the explicit %s identity', (environment) => {
    expect(resolveRuntimeEnvironment({ DAOYUAN_ENVIRONMENT: environment, VERCEL_ENV: 'staging' }))
      .toEqual({ environment, invalidVariables: [] });
  });

  it.each([{}, { DAOYUAN_ENVIRONMENT: '' }, { DAOYUAN_ENVIRONMENT: 'staging' }, { VERCEL_ENV: 'production' }])(
    'fails closed for %j',
    (environment) => {
      expect(resolveRuntimeEnvironment(environment))
        .toEqual({ environment: null, invalidVariables: ['DAOYUAN_ENVIRONMENT'] });
    },
  );
});
