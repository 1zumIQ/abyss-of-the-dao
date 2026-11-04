import { defineApp } from '@daoyuan/ops-cli/app';

/** What the `daoyuan` capabilities act on in the card data package. */
export default defineApp({
  provides: {
    cardVersions: { load: () => import('./src/versions/provision').then((module) => module.cardVersions) },
  },
});
