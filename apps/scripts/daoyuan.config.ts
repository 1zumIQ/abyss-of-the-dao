import { defineApp } from '@daoyuan/app-manifest/declaration';

/** What the `daoyuan` capabilities act on in Scripts; it has no Worker of its own. */
export default defineApp({
  provides: {
    scripts: { load: () => import('./tooling/release/provision').then((module) => module.scripts) },
    creator: { load: () => import('./tooling/build/provision').then((module) => module.creator) },
    tavernFixture: { load: () => import('./tooling/tavern/provision').then((module) => module.tavernFixture) },
  },
});
