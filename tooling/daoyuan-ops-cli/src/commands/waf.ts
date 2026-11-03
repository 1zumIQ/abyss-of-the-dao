import { wikiWafApplyContract, wikiWafPlanContract } from '@daoyuan/wiki/ops/waf/contract';
import {
  workshopWafApplyContract,
  workshopWafEmergencyContract,
  workshopWafPlanContract,
} from '@daoyuan/workshop/ops/waf/contract';

import type { CommandDefinition } from '../registry';
import { selectorCommand } from '../registry';

export const wafCommands: readonly CommandDefinition[] = [
  selectorCommand(['waf', 'plan'], 'scope', 'Plan WAF rule changes; --check fails on drift', [
    { contract: wikiWafPlanContract, implementation: '@daoyuan/wiki/ops/waf/plan' },
    { contract: workshopWafPlanContract, implementation: '@daoyuan/workshop/ops/waf/plan' },
  ]),
  selectorCommand(['waf', 'apply'], 'scope', 'Synchronize WAF rules and verify the readback', [
    { contract: wikiWafApplyContract, implementation: '@daoyuan/wiki/ops/waf/apply' },
    { contract: workshopWafApplyContract, implementation: '@daoyuan/workshop/ops/waf/apply' },
  ]),
  selectorCommand(['waf', 'emergency'], 'scope', 'Toggle an environment emergency stop rule', [
    { contract: workshopWafEmergencyContract, implementation: '@daoyuan/workshop/ops/waf/emergency' },
  ]),
];
