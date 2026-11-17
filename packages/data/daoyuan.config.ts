import { defineApp } from '@daoyuan/app-manifest/declaration';

/** What the `daoyuan` capabilities act on in the catalog data package. */
export default defineApp({
  provides: {
    // The image normalizer is server-only.
    images: { load: () => import('./src/images/provision').then((module) => module.catalogImages), conditions: ['react-server'] },
    // Summary maintenance runs a staging catalog build, which needs the build's conditions.
    catalogVersions: {
      load: () => import('./src/maintenance/provision').then((module) => module.catalogVersions),
      conditions: ['react-server'],
    },
  },
});
