import { resolve } from 'node:path';

import { defineOperation } from '../../../kernel/operation';
import { tavernFixtureStopContract } from '../contract';

/** Stops the host recorded in this fixture's root only; other hosts on any port are untouched. */
export default defineOperation(tavernFixtureStopContract, async (input, context) => {
  const result = await context.steps.run('stop-fixture', () => context.subject.provision.stop(resolve(context.repositoryRoot, input.fixture)));
  return { status: 'passed', data: { stopped: result.stopped, fixture: result.status } };
});
