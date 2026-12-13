import { resolve } from 'node:path';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../../kernel/operation';
import { tavernFixtureStopContract } from '../contract';
import { step } from '../../../kernel/step';

/** Stops the host recorded in this fixture's root only; other hosts on any port are untouched. */
export default defineOperation(tavernFixtureStopContract, Effect.fn('ops-cli.tavern.fixture.stop')(function* (input, context) {
  const result = yield* step(context, 'stop-fixture', portStep(() => context.subject.provision.stop(resolve(context.repositoryRoot, input.fixture))));
  return { status: 'passed', data: { stopped: result.stopped, fixture: result.status } };
}));
