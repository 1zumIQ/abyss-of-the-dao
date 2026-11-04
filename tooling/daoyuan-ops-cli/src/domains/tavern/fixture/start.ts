import { resolve } from 'node:path';

import { defineOperation } from '../../../kernel/operation';
import { provisionContext } from '../../../kernel/provision-context';
import { tavernFixtureStartContract } from '../contract';

export default defineOperation(tavernFixtureStartContract, async (input, context) => {
  const { status, reused } = await context.steps.run('start-fixture', () => context.subject.provision.start({
    manifestPath: resolve(context.repositoryRoot, input.fixture),
    readyTimeoutMs: Number(input.readyTimeout) * 1_000,
  }, provisionContext(context)), { debug: { operation: 'tavern.fixture.status', input: { fixture: input.fixture } } });
  return { status: 'passed', data: { reused, fixture: status } };
});
