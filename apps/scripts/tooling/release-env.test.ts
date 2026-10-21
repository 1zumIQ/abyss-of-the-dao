import { describe, expect, it } from 'vitest';

import { releaseEnvFileHints } from './release-env';

describe('releaseEnvFileHints', () => {
  it('maps each channel to its scripts and workshop env files', () => {
    expect(releaseEnvFileHints('preview')).toEqual([
      'apps/scripts/.env.preview.local',
      'apps/workshop/.env.cloudflare.preview',
    ]);
    expect(releaseEnvFileHints('prod')).toEqual([
      'apps/scripts/.env.production.local',
      'apps/workshop/.env.cloudflare.production',
    ]);
  });
});
