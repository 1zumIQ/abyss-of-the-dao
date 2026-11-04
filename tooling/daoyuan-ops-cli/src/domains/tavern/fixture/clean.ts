import { resolve } from 'node:path';

import { defineOperation } from '../../../kernel/operation';
import { tavernFixtureCleanContract } from '../contract';

export default defineOperation(tavernFixtureCleanContract, async (input, context) => {
  const manifestPath = resolve(context.repositoryRoot, input.fixture);
  const plan = await context.steps.run('plan-clean', () => context.subject.provision.planClean(manifestPath));
  if (!input.apply) {
    context.steps.skip('clean-fixture', 'Dry run: pass --apply to stop the fixture and delete its root');
    return { status: 'passed', data: { applied: false, removes: plan.removes, fixture: plan.status } };
  }
  const result = await context.steps.run('clean-fixture', () => context.subject.provision.clean(manifestPath));
  return { status: 'passed', data: { applied: true, stopped: result.stopped, removed: result.removed, instanceId: plan.status.instanceId } };
});
