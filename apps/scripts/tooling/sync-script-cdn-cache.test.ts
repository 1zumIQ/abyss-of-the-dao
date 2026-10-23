// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';

import {
  createScriptCdnCacheRules,
  type ScriptCdnCacheRule,
} from './script-cdn-cache-rules';
import { syncScriptCdnCacheRules } from './sync-script-cdn-cache';

describe('syncScriptCdnCacheRules', () => {
  it('adds only the missing release rule and verifies provider readback', async () => {
    const desired = createScriptCdnCacheRules();
    let rules: ScriptCdnCacheRule[] = [{ ...desired[0]!, id: 'latest-rule-id' }];
    const addRule = vi.fn(async (_rulesetId: string, rule: ScriptCdnCacheRule) => {
      rules = [...rules, { ...rule, id: 'release-rule-id' }];
    });
    const updateRule = vi.fn(async () => undefined);
    const createRuleset = vi.fn(async () => undefined);
    const logs: string[] = [];

    await syncScriptCdnCacheRules(
      true,
      'https://cdn.daoyuan.mayuworld.com',
      {
        readRuleset: async () => ({ id: 'ruleset-id', rules }),
        createRuleset,
        addRule,
        updateRule,
        log: (message) => logs.push(message),
      },
    );

    expect(addRule).toHaveBeenCalledWith('ruleset-id', desired[1]);
    expect(updateRule).not.toHaveBeenCalled();
    expect(createRuleset).not.toHaveBeenCalled();
    expect(logs.at(-1)).toBe('Applied and verified both Scripts CDN Cache Rules.');
  });

  it('keeps dry runs read-only', async () => {
    const addRule = vi.fn(async () => undefined);
    const updateRule = vi.fn(async () => undefined);
    const createRuleset = vi.fn(async () => undefined);

    await syncScriptCdnCacheRules(
      false,
      'https://cdn.daoyuan.mayuworld.com',
      {
        readRuleset: async () => ({ id: 'ruleset-id', rules: [] }),
        createRuleset,
        addRule,
        updateRule,
        log: () => undefined,
      },
    );

    expect(addRule).not.toHaveBeenCalled();
    expect(updateRule).not.toHaveBeenCalled();
    expect(createRuleset).not.toHaveBeenCalled();
  });
});
