import { defineApp } from '@daoyuan/ops-cli/app';

/** The fan-out fixture's Production-only Worker. */
export default defineApp({
  worker: {
    name: 'beta',
    workers: { production: 'beta' },
    deploy: { load: async () => ({ dryRun: async () => ({}) }) },
  },
});
