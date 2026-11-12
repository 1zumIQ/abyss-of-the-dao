import { defineApp, readWranglerWorkerNames } from '@daoyuan/ops-cli/app';

/** What the `daoyuan` capabilities act on in Check IP: one Production Worker without secrets. */
export default defineApp({
  worker: {
    name: 'check-ip',
    workers: readWranglerWorkerNames(import.meta.dirname),
    artifact: 'dist/server',
    deploy: { load: () => import('./tooling/build/provision').then((module) => module.checkIpDeploy) },
  },
});
