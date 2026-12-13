import { resolve } from 'node:path';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../../kernel/operation';
import { tavernFixtureCleanContract } from '../contract';
import { step } from '../../../kernel/step';

export default defineOperation(tavernFixtureCleanContract, Effect.fn('ops-cli.tavern.fixture.clean')(function* (input, context) {
  const manifestPath = resolve(context.repositoryRoot, input.fixture);
  const plan = yield* step(context, 'plan-clean', portStep(() => context.subject.provision.planClean(manifestPath)));
  if (!input.apply) {
    context.steps.skip('clean-fixture', 'Dry run: pass --apply to stop the fixture and delete its root');
    return { status: 'passed', data: { applied: false, removes: plan.removes, fixture: plan.status } };
  }
  const result = yield* step(context, 'clean-fixture', portStep(() => context.subject.provision.clean(manifestPath)));
  return { status: 'passed', data: { applied: true, stopped: result.stopped, removed: result.removed, instanceId: plan.status.instanceId } };
}));
