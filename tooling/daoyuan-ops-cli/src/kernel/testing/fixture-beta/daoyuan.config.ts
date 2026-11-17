import { defineApp } from '@daoyuan/app-manifest/declaration';

/** The fan-out fixture's Production-only Worker. */
export default defineApp({
  worker: {
    name: 'beta',
    workers: { production: 'beta' },
    deploy: { load: async () => ({ dryRun: async () => ({}) }) },
  },
});
