import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { dbPreflightContract } from './contract';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { step } from '../../kernel/step';

export default defineOperation(dbPreflightContract, Effect.fn('ops-cli.db.preflight')(function* ({ target }, context) {
  const database = context.subject.provision;
  const connection = yield* step(context, 'resolve-connection', portStep(() => (
    database.connection(target, 'preflight', provisionContext(context))
  )));
  const evidence = yield* step(context, 'read-preflight', portStep(() => database.preflight(target, connection)));
  const artifactPath = yield* awaitPort(context.artifacts.writeJson('preflight.json', evidence));
  return {
    status: 'passed',
    artifactPath,
    data: {
      target,
      databaseName: evidence.data.databaseName,
      roleName: evidence.data.roleName,
      journal: evidence.data.journal,
      activity: evidence.data.activity,
    },
  };
}));
