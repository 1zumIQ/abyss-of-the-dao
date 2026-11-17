import { defineApp } from '@daoyuan/app-manifest/declaration';

/** A declaration the fan-out fixture runs against; `alpha` has both targets, `beta` only Production. */
export default defineApp({
  worker: {
    name: 'alpha',
    workers: { preview: 'alpha-preview', production: 'alpha' },
    deploy: { load: async () => ({ dryRun: async () => ({}) }) },
  },
});
