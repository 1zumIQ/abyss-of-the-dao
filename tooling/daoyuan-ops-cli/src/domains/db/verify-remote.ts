import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { dbVerifyRemoteContract } from './contract';

export default defineOperation(dbVerifyRemoteContract, async ({ target }, context) => {
  const database = context.subject.provision;
  const connection = await context.steps.run('resolve-connection', () => (
    database.connection(target, 'verify-remote', provisionContext(context))
  ));
  const evidence = await context.steps.run('verify-catalog', () => database.verifyRemote(target, connection));
  const artifactPath = await context.artifacts.writeJson('remote-catalog.json', evidence);
  return { status: 'passed', artifactPath, data: { target, verified: true } };
});
