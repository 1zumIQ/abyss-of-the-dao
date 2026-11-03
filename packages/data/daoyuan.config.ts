import { defineApp } from '@daoyuan/ops-cli/app';

/** What the `daoyuan` capabilities act on in the catalog data package. */
export default defineApp({
  provides: {
    // The image normalizer is server-only.
    images: { load: () => import('./src/images/provision').then((module) => module.catalogImages), conditions: ['react-server'] },
  },
});
