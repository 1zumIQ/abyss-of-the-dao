import { defineApp } from '@daoyuan/ops-cli/app';

/** What the `daoyuan` capabilities act on in the Notification Worker. */
export default defineApp({
  worker: {
    name: 'notifications',
    workers: { preview: 'daoyuan-notifications-preview', production: 'daoyuan-notifications' },
    deploymentInput: 'cloudflare-env-file',
    deploy: { load: () => import('./tooling/build/provision').then((module) => module.notificationsDeploy) },
  },
});
