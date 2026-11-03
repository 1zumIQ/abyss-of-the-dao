// @vitest-environment node
import { createTestOperationContext } from '@daoyuan/cli/operation-testing';
import { scriptsSyncRulesContract } from '@daoyuan/ops-cli/contracts/scripts';
import { describe, expect, it } from 'vitest';

import syncRules from './sync-rules';

describe('scripts.scripts.sync-rules', () => {
  it('rejects --check with --apply while parsing the input', () => {
    expect(scriptsSyncRulesContract.input.safeParse({ check: true, apply: true }).success).toBe(false);
    expect(scriptsSyncRulesContract.input.safeParse({ check: true }).data).toEqual({ check: true, apply: false });
  });

  it('blocks without a zone', async () => {
    // An empty workspace keeps the developer's Scripts env files out of the test.
    const { context } = await createTestOperationContext({ workspaceRoot: '/nonexistent' });
    await expect(syncRules.run({ check: false, apply: false }, context))
      .rejects.toMatchObject({ status: 'blocked', missing: ['CLOUDFLARE_ZONE_ID'] });
  });
});
