import { defineOperation, failed } from '@daoyuan/cli/operation';

import {
  formatWorkshopRemotePreflightFailure,
  runWorkshopRemoteDatabasePreflight,
} from '../../database/remote-preflight';
import { dbPreflightContract } from './contract';
import { workshopDatabaseConnection } from './environment';

export default defineOperation(dbPreflightContract, async ({ target }, context) => {
  const connection = await context.steps.run(
    'resolve-connection',
    async () => workshopDatabaseConnection(context, target, `db:preflight:${target}`),
  );
  const evidence = await context.steps.run('read-preflight', async () => {
    try {
      return await runWorkshopRemoteDatabasePreflight(target, connection);
    } catch (error) {
      throw failed(formatWorkshopRemotePreflightFailure(error));
    }
  });
  const artifactPath = await context.artifacts.write('preflight.json', `${JSON.stringify(evidence, null, 2)}\n`);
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
