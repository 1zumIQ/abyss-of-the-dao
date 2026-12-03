import { describe, expect, it } from 'vitest';
import { CLOUDFLARE_WAF_PHASES, createCloudflareWafPlanner, type CloudflareWafDesiredRule } from '@daoyuan/cloudflare-waf/rules';

const rule: CloudflareWafDesiredRule = {
  phase: CLOUDFLARE_WAF_PHASES.responseHeadersTransform, ref: 'headers', description: 'Headers', expression: 'true',
  enabled: true, action: 'rewrite', action_parameters: { headers: {
    'x-a': { operation: 'set', value: 'fixed' }, 'x-b': { operation: 'add', expression: 'ip.src.country' }, 'x-c': { operation: 'remove' },
  } },
};
const planner = createCloudflareWafPlanner([rule], new Set());

describe('response header transform readback', () => {
  it('reuses equivalent operations regardless of header order', () => {
    const current = { ...rule, id: 'id', action_parameters: { headers: {
      'x-c': { operation: 'remove' }, 'x-b': { expression: 'ip.src.country', operation: 'add' }, 'x-a': { value: 'fixed', operation: 'set' },
    } } };
    expect(planner.planCloudflareWafRules(rule.phase, [current])).toMatchObject({ add: [], update: [], reuse: [{ id: 'id' }] });
  });

  it.each([{ operation: 'set' }, { operation: 'add', value: 'both', expression: 'ip.src' }, { operation: 'remove', value: 'extra' }])(
    'rejects malformed managed operations %#', (operation) => {
      expect(() => planner.planCloudflareWafRules(rule.phase, [{ ...rule, action_parameters: { headers: { 'x-a': operation } } }])).toThrow();
    },
  );
});
