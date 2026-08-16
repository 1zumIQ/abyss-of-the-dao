import { runWorkshopRebaselineCli } from './rebaseline';
import type { WorkshopRebaselineTarget } from './rebaseline-contract';

const productionRebaselineTarget = Object.freeze({
  environment: 'production',
  platform: 'cloudflare',
  neonProjectId: 'dawn-butterfly-89126363',
  databaseName: 'neondb',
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
