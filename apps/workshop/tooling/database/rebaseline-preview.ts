import { runWorkshopRebaselineCli } from './rebaseline';
import type { WorkshopRebaselineTarget } from './rebaseline-contract';

const previewRebaselineTarget = Object.freeze({
  environment: 'preview',
  platform: 'cloudflare',
  neonProjectId: 'polished-frog-76125629',
  databaseName: 'neondb',
  sourceCatalog: Object.freeze({
    manifestSha256:
      'f049e5050746d23104f4003f361e92aa5f7253071eced34c6c4779f8db86125e',
    tableCount: 46,
    objectCount: 419,
  }),
  cloudflare: Object.freeze({
    workerName: 'daoyuan-workshop-preview',
    publicBucketName: 'daoyuan-workshop-preview-public',
    privateBucketName: 'daoyuan-workshop-preview-private',
    hyperdriveId: '6b1b4100c5ed44729f85372639074d42',
    validationWorkflowName: 'daoyuan-workshop-preview-validation',
    publicationWorkflowName: 'daoyuan-workshop-preview-publication',
  }),
} satisfies WorkshopRebaselineTarget);

await runWorkshopRebaselineCli(previewRebaselineTarget);
