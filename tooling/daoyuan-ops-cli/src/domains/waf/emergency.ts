import { defineOperation } from '../../kernel/operation';
import { wafEmergencyContract } from './contract';
import { wafClient } from './ruleset-sync';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { step } from '../../kernel/step';

export default defineOperation(wafEmergencyContract, Effect.fn('ops-cli.waf.emergency')(function* (input, context) {
  const dependencies = wafClient(input.zoneId, context);
  // The placement only targets rulesets that declare an emergency stop.
  const emergency = yield* awaitPort(context.subject.ruleset.emergency!.load());
  const summary = yield* step(context, input.apply ? 'apply-emergency-state' : 'plan-emergency-state', portStep(() => (
    emergency.set({ environment: input.target, active: input.state === 'on', apply: input.apply }, dependencies)
  )));
  return { status: 'passed', data: { target: input.target, ...summary, applied: summary.changed } };
}));
