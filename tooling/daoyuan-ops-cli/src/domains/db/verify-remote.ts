import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { dbVerifyRemoteContract } from './contract';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { step } from '../../kernel/step';

export default defineOperation(dbVerifyRemoteContract, Effect.fn('ops-cli.db.verify-remote')(function* ({ target }, context) {
  const database = context.subject.provision;
  const connection = yield* step(context, 'resolve-connection', portStep(() => (
    database.connection(target, 'verify-remote', provisionContext(context))
  )));
  const evidence = yield* step(context, 'verify-catalog', portStep(() => database.verifyRemote(target, connection)));
  const artifactPath = yield* awaitPort(context.artifacts.writeJson('remote-catalog.json', evidence));
  return { status: 'passed', artifactPath, data: { target, verified: true } };
}));
