import { defineOperation } from '../../kernel/operation';
import { wafEmergencyContract } from './contract';
import { wafClient } from './ruleset-sync';

export default defineOperation(wafEmergencyContract, async (input, context) => {
  const dependencies = wafClient(input.zoneId, context);
  // The placement only targets rulesets that declare an emergency stop.
  const emergency = await context.subject.ruleset.emergency!.load();
  const summary = await context.steps.run(input.apply ? 'apply-emergency-state' : 'plan-emergency-state', () => (
    emergency.set({ environment: input.target, active: input.state === 'on', apply: input.apply }, dependencies)
  ));
  return { status: 'passed', data: { target: input.target, ...summary, applied: summary.changed } };
});
