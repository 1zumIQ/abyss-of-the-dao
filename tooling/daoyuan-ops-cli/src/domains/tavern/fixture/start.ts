import { resolve } from 'node:path';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../../kernel/operation';
import { provisionContext } from '../../../kernel/provision-context';
import { tavernFixtureStartContract } from '../contract';
import { step } from '../../../kernel/step';

export default defineOperation(tavernFixtureStartContract, Effect.fn('ops-cli.tavern.fixture.start')(function* (input, context) {
  const { status, reused } = yield* step(context, 'start-fixture', portStep(() => context.subject.provision.start({
    manifestPath: resolve(context.repositoryRoot, input.fixture),
    readyTimeoutMs: Number(input.readyTimeout) * 1_000,
  }, provisionContext(context))), { debug: { operation: 'tavern.fixture.status', input: { fixture: input.fixture } } });
  return { status: 'passed', data: { reused, fixture: status } };
}));
