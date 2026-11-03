import { describe, expect, it } from 'vitest';

import { withoutApplicationVariables, workersBuildEnvironment, wranglerPublishEnvironment } from './environment';

describe('Workers Builds environment', () => {
  it('removes application variables and restores only the build input', () => {
    const source = { PATH: '/bin', DAOYUAN_SECRET: 'x', CLOUDFLARE_API_TOKEN: 'y', NEXT_PUBLIC_SITE_URL: 'z' };
    expect(withoutApplicationVariables(source, ['DAOYUAN_', 'CLOUDFLARE_'])).toEqual({ PATH: '/bin', NEXT_PUBLIC_SITE_URL: 'z' });
    expect(workersBuildEnvironment(source, ['DAOYUAN_', 'CLOUDFLARE_', 'NEXT_PUBLIC_'], { DAOYUAN_ENVIRONMENT: 'production' }))
      .toEqual({
        PATH: '/bin',
        DAOYUAN_ENVIRONMENT: 'production',
        CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
        CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
      });
  });

  it('publishes without a Wrangler environment or dotenv input', () => {
    expect(wranglerPublishEnvironment({ PATH: '/bin', CLOUDFLARE_ENV: 'preview' }, { WRANGLER_OUTPUT_FILE_PATH: '/tmp/out.json' }))
      .toEqual({
        PATH: '/bin',
        CLOUDFLARE_ENV: '',
        CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
        CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
        WRANGLER_LOG: 'error',
        WRANGLER_OUTPUT_FILE_PATH: '/tmp/out.json',
      });
  });
});
