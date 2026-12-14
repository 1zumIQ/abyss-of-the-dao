import { resolve } from 'node:path';

import { defineOperation } from '../../../kernel/operation';
import { provisionContext } from '../../../kernel/provision-context';
import { failed } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import { updateAcceptance } from '../../acceptance/store';
import { tavernFixtureCreateContract } from '../contract';
import { step } from '../../../kernel/step';

/** A new identity every time; continuing an existing fixture is `tavern fixture start`. */
export default defineOperation(tavernFixtureCreateContract, Effect.fn('ops-cli.tavern.fixture.create')(function* (input, context) {
  const path = (value: string) => resolve(context.repositoryRoot, value);
  const { status } = yield* step(context, 'create-fixture', portStep(() => context.subject.provision.create({
    dependencies: path(input.dependencies),
    scenarioPath: path(input.scenario),
    port: Number(input.port),
    ...(input.tavernSource ? { tavernSource: path(input.tavernSource) } : {}),
    ...(input.helperSource ? { helperSource: path(input.helperSource) } : {}),
    readyTimeoutMs: Number(input.readyTimeout) * 1_000,
  }, provisionContext(context))));
  if (input.acceptance) {
    const acceptance = input.acceptance;
    yield* step(context, 'record-resource', updateAcceptance(context.repositoryRoot, context.environment, acceptance, (record) => {
      if (!record) throw failed(`No acceptance record ${acceptance}; the fixture ${status.instanceId} was created but not recorded`);
      return {
        ...record,
        resources: [...record.resources, {
          kind: 'tavern-fixture', id: status.instanceId, target: 'local', disposition: 'disposable',
          locator: { fixture: status.manifestPath, port: String(status.port) }, recordedAt: new Date().toISOString(),
        }],
      };
    }));
  }
  return { status: 'passed', artifactPath: status.manifestPath, data: { created: true, fixture: status } };
}));
