import { describe, expect, it } from 'vitest';

import {
  resolveRuntimeEnvironment,
} from '@daoyuan/schema/runtime-environment';

describe('resolveRuntimeEnvironment', () => {
  it('prefers the provider-neutral identity and accepts a matching Vercel adapter', () => {
    expect(resolveRuntimeEnvironment({
      DAOYUAN_ENVIRONMENT: 'preview',
    })).toEqual({
      environment: 'preview',
      invalidVariables: [],
    });
    expect(resolveRuntimeEnvironment({
      DAOYUAN_ENVIRONMENT: 'production',
      VERCEL_ENV: 'production',
    })).toEqual({
      environment: 'production',
      invalidVariables: [],
    });
  });

  it('retains Vercel as a compatibility fallback', () => {
    expect(resolveRuntimeEnvironment({
      VERCEL_ENV: 'development',
    })).toEqual({
      environment: 'development',
      invalidVariables: [],
    });
  });

  it('fails closed for invalid or conflicting identities', () => {
    expect(resolveRuntimeEnvironment({
      DAOYUAN_ENVIRONMENT: 'preview',
      VERCEL_ENV: 'production',
    })).toEqual({
      environment: null,
      invalidVariables: ['DAOYUAN_ENVIRONMENT', 'VERCEL_ENV'],
    });
    expect(resolveRuntimeEnvironment({})).toEqual({
      environment: null,
      invalidVariables: ['DAOYUAN_ENVIRONMENT'],
    });
  });
});
