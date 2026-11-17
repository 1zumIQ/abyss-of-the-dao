import { describe, expect, it } from 'vitest';

import { parseWorkersBuildTarget, workersBuildCheckEnvironment, wranglerArguments } from './workers-builds';

describe('parseWorkersBuildTarget', () => {
  it('reads the trigger target', () => {
    expect(parseWorkersBuildTarget({ DAOYUAN_ENVIRONMENT: 'preview' })).toBe('preview');
    expect(parseWorkersBuildTarget({ DAOYUAN_ENVIRONMENT: 'production' })).toBe('production');
  });

  it('rejects a trigger without a valid target', () => {
    // Operator-facing error with no code or field detail.
    expect(() => parseWorkersBuildTarget({})).toThrow('Invalid Notification Worker Workers Builds input');
    expect(() => parseWorkersBuildTarget({ DAOYUAN_ENVIRONMENT: 'development' })).toThrow('Invalid Notification Worker Workers Builds input');
  });
});

describe('workersBuildCheckEnvironment', () => {
  it('withholds account and application variables from checks', () => {
    expect(workersBuildCheckEnvironment({
      CLOUDFLARE_API_TOKEN: 'token',
      DAOYUAN_ENVIRONMENT: 'preview',
      NODE_OPTIONS: '--max-old-space-size=4096',
    })).toEqual({ NODE_OPTIONS: '--max-old-space-size=4096' });
  });
});

describe('wranglerArguments', () => {
  it('selects the trigger target for each action', () => {
    expect(wranglerArguments('preview', 'prepare')).toEqual(['deploy', '--dry-run', '--outdir', 'dist', '--env=preview']);
    expect(wranglerArguments('preview', 'upload')).toEqual(['versions', 'upload', '--env=preview']);
    expect(wranglerArguments('production', 'deploy')).toEqual(['deploy', '--env=']);
  });
});
