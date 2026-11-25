import { defineApp } from '@daoyuan/app-manifest/declaration';

/**
 * What the `daoyuan` capabilities act on in the data packages: the catalog
 * (`@daoyuan/data`) and the card data derived from it (`@daoyuan/card-data`).
 * The operation worker runs in this workspace and reaches both packages
 * through their exports.
 */
export default defineApp({
  provides: {
    // The image normalizer is server-only.
    images: { load: () => import('./src/catalog-images').then((module) => module.catalogImages), conditions: ['react-server'] },
    // Summary maintenance runs a staging catalog build, which needs the build's conditions.
    catalogVersions: {
      load: () => import('./src/catalog-versions').then((module) => module.catalogVersions),
      conditions: ['react-server'],
    },
    cardVersions: { load: () => import('./src/card-versions').then((module) => module.cardVersions) },
  },
});
