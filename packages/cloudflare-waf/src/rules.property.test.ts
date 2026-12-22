import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  CLOUDFLARE_WAF_PHASES,
  cloudflareWafRuleInput,
  createCloudflareWafPlanner,
  type CloudflareWafDesiredRule,
  type CloudflareWafPhase,
  type CloudflareWafRuleState,
} from '@daoyuan/cloudflare-waf/rules';

const base = {
  description: fc.string({ maxLength: 16 }),
  expression: fc.stringMatching(/^\(http\.host eq "[a-z.]{1,12}"\)$/u),
  enabled: fc.boolean(),
};

const headerOperationArb = fc.oneof(
  fc.record({ operation: fc.constantFrom('set' as const, 'add' as const), value: fc.string({ maxLength: 12 }) }),
  fc.record({ operation: fc.constantFrom('set' as const, 'add' as const), expression: fc.constantFrom('cf.ray_id', 'http.host') }),
  fc.record({ operation: fc.constant('remove' as const) }),
);

/** Desired rules of every kind, each in the phase its action belongs to. */
const ruleKindArb = fc.oneof(
  fc.record({ ...base, action: fc.constant('block' as const), phase: fc.constant(CLOUDFLARE_WAF_PHASES.custom) }),
  fc.record({
    ...base,
    action: fc.constant('block' as const),
    phase: fc.constant(CLOUDFLARE_WAF_PHASES.ratelimit),
    ratelimit: fc.record({
      characteristics: fc.uniqueArray(fc.constantFrom('ip.src', 'cf.colo.id', 'http.request.headers["x"]'), { minLength: 1 }),
      period: fc.constantFrom(10, 60),
      requests_per_period: fc.integer({ min: 1, max: 1_000 }),
      mitigation_timeout: fc.constantFrom(10, 60, 600),
    }),
  }),
  fc.record({
    ...base,
    action: fc.constant('redirect' as const),
    phase: fc.constant(CLOUDFLARE_WAF_PHASES.redirect),
    action_parameters: fc.record({
      from_value: fc.record({
        status_code: fc.constantFrom(301, 302),
        target_url: fc.record({ value: fc.webUrl() }),
        preserve_query_string: fc.boolean(),
      }, { requiredKeys: ['status_code', 'target_url'] }),
    }),
  }),
  fc.record({
    ...base,
    action: fc.constant('rewrite' as const),
    phase: fc.constant(CLOUDFLARE_WAF_PHASES.responseHeadersTransform),
    action_parameters: fc.record({
      headers: fc.dictionary(fc.stringMatching(/^[A-Za-z0-9-]{1,12}$/u), headerOperationArb, { minKeys: 1, maxKeys: 4 }),
    }),
  }),
  fc.record({
    ...base,
    action: fc.constant('set_cache_settings' as const),
    phase: fc.constant(CLOUDFLARE_WAF_PHASES.cacheSettings),
    action_parameters: fc.record({
      cache: fc.boolean(),
      edge_ttl: fc.record({ mode: fc.constantFrom('respect_origin', 'bypass_by_default') }),
      browser_ttl: fc.record({ mode: fc.constantFrom('respect_origin', 'bypass_by_default') }),
    }),
  }),
);

const rulesArb = fc.array(ruleKindArb, { maxLength: 8 }).map((rules) => rules.map((rule, index) => ({
  ...rule,
  ref: `daoyuan_rule_${index}`,
}) as CloudflareWafDesiredRule));

const PHASES = Object.values(CLOUDFLARE_WAF_PHASES);

/** What the Rulesets API returns for a written rule: an ID, its own fields, and lists in its own order. */
function liveState(rule: CloudflareWafDesiredRule, id: string, reorder: boolean): CloudflareWafRuleState {
  const input = cloudflareWafRuleInput(rule);
  const parameters = input.action_parameters;
  return {
    ...input,
    ...(reorder && input.ratelimit
      ? { ratelimit: { ...input.ratelimit, characteristics: [...input.ratelimit.characteristics].reverse() } }
      : {}),
    ...(reorder && parameters && 'headers' in parameters
      ? { action_parameters: { headers: Object.fromEntries(Object.entries(parameters.headers).reverse()) } }
      : {}),
    id,
    version: '3',
    last_updated: '2026-12-08T00:00:00.000Z',
  };
}

type Ruleset = Record<CloudflareWafPhase, CloudflareWafRuleState[]>;

function ruleset(initial: (phase: CloudflareWafPhase) => CloudflareWafRuleState[]): Ruleset {
  const phases = {} as Ruleset;
  for (const phase of PHASES) phases[phase] = initial(phase);
  return phases;
}

function applyPlan(live: Ruleset, planner: ReturnType<typeof createCloudflareWafPlanner>, reorder: boolean): void {
  for (const phase of PHASES) {
    const plan = planner.planCloudflareWafRules(phase, live[phase]);
    for (const rule of plan.add) live[phase].push(liveState(rule, `added_${rule.ref}`, reorder));
    for (const { id, desired } of plan.update) {
      const index = live[phase].findIndex((state) => state.id === id);
      live[phase][index] = liveState(desired, id, reorder);
    }
  }
}

describe('Cloudflare WAF rule planning', () => {
  it('plans nothing once every phase holds what an apply wrote, whatever order the API returns lists in', () => {
    fc.assert(
      fc.property(rulesArb, fc.boolean(), fc.array(fc.nat(), { maxLength: 4 }), (rules, reorder, emergencyPicks) => {
        const emergency = new Set(emergencyPicks.flatMap((pick) => (rules.length === 0 ? [] : [rules[pick % rules.length]!.ref])));
        const planner = createCloudflareWafPlanner(rules, emergency);
        // A rule another owner manages, which planning preserves untouched.
        const live = ruleset((phase) => [{ id: `foreign_${phase}`, ref: `foreign_${phase}`, action: 'log', expression: 'true' }]);

        applyPlan(live, planner, reorder);
        // An emergency switch flipped on the dashboard stays as it is.
        for (const phase of PHASES) {
          for (const state of live[phase]) if (state.ref && emergency.has(state.ref)) state.enabled = !state.enabled;
        }

        for (const phase of PHASES) {
          const plan = planner.planCloudflareWafRules(phase, live[phase]);
          expect(plan.add).toEqual([]);
          expect(plan.update).toEqual([]);
          expect(plan.reuse.map(({ ref }) => ref)).toEqual(rules.filter((rule) => rule.phase === phase).map(({ ref }) => ref));
        }
      }),
      { numRuns: 200, seed: 20261226 },
    );
  });

  it('converges after one apply from rules written for an earlier baseline', () => {
    fc.assert(
      fc.property(rulesArb, rulesArb, (earlier, rules) => {
        const live = ruleset(() => []);
        // The earlier baseline used the same refs in the same phases only where its kind matches.
        const previous = earlier.filter((rule, index) => rules[index]?.phase === rule.phase);
        applyPlan(live, createCloudflareWafPlanner(previous, new Set()), false);

        const planner = createCloudflareWafPlanner(rules, new Set());
        applyPlan(live, planner, true);
        for (const phase of PHASES) {
          const plan = planner.planCloudflareWafRules(phase, live[phase]);
          expect(plan.add.length + plan.update.length).toBe(0);
        }
      }),
      { numRuns: 200, seed: 20261227 },
    );
  });
});
