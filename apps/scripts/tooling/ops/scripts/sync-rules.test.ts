// @vitest-environment node
import { createTestOperationContext } from '@daoyuan/cli/operation-testing';
import { describe, expect, it } from 'vitest';

import type { ScriptCdnCacheSyncSummary } from '../../sync-script-cdn-cache';
import syncRules, { scriptCdnCacheSyncOutcome } from './sync-rules';

const summary = (drift: boolean): ScriptCdnCacheSyncSummary => ({
  assetOrigin: 'https://cdn.example',
  rulesetExists: true,
  reuse: [],
  update: drift ? ['latest'] : [],
  add: [],
  drift,
  applied: false,
  verified: false,
});

describe('scriptCdnCacheSyncOutcome', () => {
  it('fails only a drifted --check', () => {
    expect(scriptCdnCacheSyncOutcome(summary(true), true)).toMatchObject({ status: 'failed', reason: expect.stringContaining('1 to update') });
    expect(scriptCdnCacheSyncOutcome(summary(true), false)).toEqual({ status: 'passed' });
    expect(scriptCdnCacheSyncOutcome(summary(false), true)).toEqual({ status: 'passed' });
  });
});

describe('scripts.scripts.sync-rules', () => {
  it('rejects --check with --apply and blocks without a zone', async () => {
    const { context } = await createTestOperationContext();
    await expect(syncRules.run({ check: true, apply: true }, context))
      .rejects.toMatchObject({ status: 'failed', message: expect.stringContaining('mutually exclusive') });
    await expect(syncRules.run({ check: false, apply: false }, context))
      .rejects.toMatchObject({ status: 'blocked', missing: ['CLOUDFLARE_ZONE_ID'] });
  });
});
