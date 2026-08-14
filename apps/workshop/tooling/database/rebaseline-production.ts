import { runWorkshopRebaselineCli } from './rebaseline';
import type { WorkshopRebaselineTarget } from './rebaseline-contract';

const productionRebaselineTarget = Object.freeze({
  environment: 'production',
  platform: 'cloudflare',
  neonProjectId: 'dawn-butterfly-89126363',
  databaseName: 'neondb',
  sourceCatalog: Object.freeze({
    manifestSha256:
      'f049e5050746d23104f4003f361e92aa5f7253071eced34c6c4779f8db86125e',
    tableCount: 46,
    objectCount: 419,
  }),
  cloudflare: Object.freeze({
    workerName: 'daoyuan-workshop',
    publicBucketName: 'daoyuan-workshop-public',
    privateBucketName: 'daoyuan-workshop-private',
    hyperdriveId: '730ee51c44634c32842d9e398dd52d5b',
    validationWorkflowName: 'daoyuan-workshop-validation',
    publicationWorkflowName: 'daoyuan-workshop-publication',
  }),
} satisfies WorkshopRebaselineTarget);

await runWorkshopRebaselineCli(productionRebaselineTarget);
