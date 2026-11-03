import { defineOperation, failed } from '@daoyuan/cli/operation';
import { dbVerifyRemoteContract } from '@daoyuan/ops-cli/contracts/db';

import {
  formatWorkshopRemoteCatalogFailure,
  runWorkshopRemoteCatalogVerification,
} from '../../database/remote-catalog-verifier';
import { workshopDatabaseConnection } from './environment';

export default defineOperation(dbVerifyRemoteContract, async ({ target }, context) => {
  const connection = await context.steps.run(
    'resolve-connection',
    async () => workshopDatabaseConnection(context, target, `db:verify-remote:${target}`),
  );
  const evidence = await context.steps.run('verify-catalog', async () => {
    try {
      return await runWorkshopRemoteCatalogVerification(target, connection);
    } catch (error) {
      throw failed(formatWorkshopRemoteCatalogFailure(error));
    }
  });
  const artifactPath = await context.artifacts.writeJson('remote-catalog.json', evidence);
  return { status: 'passed', artifactPath, data: { target, verified: true } };
});
