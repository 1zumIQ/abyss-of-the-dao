import { resolve } from 'node:path';

import { failed } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../../kernel/operation';
import { tavernFixtureStatusContract } from '../contract';
import { step } from '../../../kernel/step';

/**
 * Read-only. With `--expect-instance`, continuing a journey requires the
 * manifest and the host actually serving its port to carry that instance.
 */
export default defineOperation(tavernFixtureStatusContract, Effect.fn('ops-cli.tavern.fixture.status')(function* (input, context) {
  const status = yield* step(context, 'read-fixture', portStep(() => context.subject.provision.status(resolve(context.repositoryRoot, input.fixture))));
  if (input.expectInstance) {
    yield* step(context, 'verify-identity', Effect.gen(function* () {
      if (status.instanceId !== input.expectInstance) {
        return yield* Effect.fail(failed(`The fixture is instance ${status.instanceId}, not ${input.expectInstance}; it was recreated, so continue with a fresh journey`));
      }
      if (!status.ready) {
        const served = status.served.reachable
          ? `serves ${status.served.instanceId ?? 'an unknown identity'}`
          : 'does not answer';
        return yield* Effect.fail(failed(`Port ${status.port} ${served}; start this fixture with daoyuan tavern fixture start --fixture ${input.fixture}`));
      }
    }));
  }
  return { status: 'passed', data: { fixture: status } };
}));
