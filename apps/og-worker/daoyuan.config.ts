import { defineApp } from '@daoyuan/app-manifest/declaration';
import { readWranglerWorkerNames } from '@daoyuan/workers-builds/wrangler-source';

/** What the `daoyuan` capabilities act on in the OG Worker. */
export default defineApp({
  worker: {
    name: 'og',
    workers: readWranglerWorkerNames(import.meta.dirname),
    deploymentInput: 'cloudflare-env-file',
    deploy: { load: () => import('./tooling/build/provision').then((module) => module.ogDeploy) },
  },
});
