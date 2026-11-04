import { resolve } from 'node:path';

import { failed } from '@daoyuan/cli/operation';

import { defineOperation } from '../../../kernel/operation';
import { tavernFixtureStatusContract } from '../contract';

/**
 * Read-only. With `--expect-instance`, continuing a journey requires the
 * manifest and the host actually serving its port to carry that instance.
 */
export default defineOperation(tavernFixtureStatusContract, async (input, context) => {
  const status = await context.steps.run('read-fixture', () => context.subject.provision.status(resolve(context.repositoryRoot, input.fixture)));
  if (input.expectInstance) {
    await context.steps.run('verify-identity', async () => {
      if (status.instanceId !== input.expectInstance) {
        throw failed(`The fixture is instance ${status.instanceId}, not ${input.expectInstance}; it was recreated, so continue with a fresh journey`);
      }
      if (!status.ready) {
        const served = status.served.reachable
          ? `serves ${status.served.instanceId ?? 'an unknown identity'}`
          : 'does not answer';
        throw failed(`Port ${status.port} ${served}; start this fixture with daoyuan tavern fixture start --fixture ${input.fixture}`);
      }
    });
  }
  return { status: 'passed', data: { fixture: status } };
});
