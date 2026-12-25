import { switchFlag } from '@daoyuan/cli/operation';
import { targetSchema, zoneIdSchema as zoneId } from '@daoyuan/cli/target';
import * as z from 'zod';

import { defineOperationContract, eachRuleset } from '../../kernel/operation';

/**
 * WAF rulesets the Apps declare on the shared Cloudflare zone. Keep the
 * names in step with the declarations.
 */
const ruleset = z.enum(['applause', 'artifact', 'site']);
/** Rulesets that declare an emergency stop. */
const emergencyRuleset = z.enum(['artifact']);
const check = switchFlag('Fail when the zone has drifted');

export const wafPlanContract = defineOperationContract({
  id: 'waf.plan',
  summary: 'Plan WAF rule changes against the declared rulesets (every ruleset without --ruleset)',
  input: z.strictObject({ ruleset: ruleset.optional().describe('Ruleset to plan'), zoneId, check }),
  mutating: false,
  runsIn: eachRuleset(),
  timeoutMs: 120_000,
});

export const wafApplyContract = defineOperationContract({
  id: 'waf.apply',
  summary: 'Synchronize the declared WAF rulesets and verify the readback (every ruleset without --ruleset)',
  input: z.strictObject({
    ruleset: ruleset.optional().describe('Ruleset to synchronize'),
    zoneId,
    apply: switchFlag('Write the planned changes'),
  }),
  mutating: true,
  runsIn: eachRuleset(),
  timeoutMs: 300_000,
});

export const wafEmergencyContract = defineOperationContract({
  id: 'waf.emergency',
  summary: "Toggle a ruleset's emergency stop rule for one target",
  input: z.strictObject({
    target: targetSchema,
    // An emergency stop is a targeted incident write, never a fan-out.
    ruleset: emergencyRuleset.describe('Ruleset whose emergency stop rule is toggled'),
    state: z.enum(['on', 'off']).describe('Requested emergency stop state'),
    zoneId,
    apply: switchFlag('Write the requested state'),
  }),
  mutating: true,
  runsIn: eachRuleset('emergency'),
  timeoutMs: 120_000,
});
