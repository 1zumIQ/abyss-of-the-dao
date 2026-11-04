import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { dbPreflightContract } from './contract';

export default defineOperation(dbPreflightContract, async ({ target }, context) => {
  const database = context.subject.provision;
  const connection = await context.steps.run('resolve-connection', () => (
    database.connection(target, 'preflight', provisionContext(context))
  ));
  const evidence = await context.steps.run('read-preflight', () => database.preflight(target, connection));
  const artifactPath = await context.artifacts.writeJson('preflight.json', evidence);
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
});
