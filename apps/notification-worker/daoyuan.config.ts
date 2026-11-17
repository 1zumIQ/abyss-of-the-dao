import { defineApp } from '@daoyuan/app-manifest/declaration';
import { readWranglerWorkerNames } from '@daoyuan/workers-builds/wrangler-source';

/** What the `daoyuan` capabilities act on in the Notification Worker. */
export default defineApp({
  worker: {
    name: 'notifications',
    workers: readWranglerWorkerNames(import.meta.dirname),
    deploymentInput: 'cloudflare-env-file',
    deploy: { load: () => import('./tooling/build/provision').then((module) => module.notificationsDeploy) },
  },
});
