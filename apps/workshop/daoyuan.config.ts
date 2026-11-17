import { defineApp } from '@daoyuan/app-manifest/declaration';
import { readWranglerWorkerNames } from '@daoyuan/workers-builds/wrangler-source';

/** What the `daoyuan` capabilities act on in Workshop. */
export default defineApp({
  worker: {
    name: 'workshop',
    workers: readWranglerWorkerNames(import.meta.dirname),
    deploy: { load: () => import('./tooling/deployment/provision').then((module) => module.workshopDeploy) },
    responseStore: true,
  },
  waf: {
    packageFilter: '@daoyuan/workshop',
    rulesets: {
      artifact: {
        load: () => import('./tooling/firewall/provision').then((module) => module.artifactRuleset),
        emergency: { load: () => import('./tooling/firewall/provision').then((module) => module.artifactEmergency) },
      },
    },
  },
  provides: {
    workshopAuthoring: { load: () => import('./tooling/authoring/provision').then((module) => module.workshopAuthoring) },
    database: { load: () => import('./tooling/database/provision').then((module) => module.workshopDatabase) },
    // Administrator services read the Workshop server graph.
    identity: {
      load: () => import('./tooling/identity/provision').then((module) => module.workshopIdentity),
      conditions: ['react-server', 'workshop-node'],
    },
    bucketCors: { load: () => import('./tooling/storage/provision').then((module) => module.workshopBucketCors) },
    scriptReview: {
      load: () => import('./tooling/script-review/provision').then((module) => module.workshopScriptReview),
      conditions: ['react-server'],
    },
    revalidationSmoke: { load: () => import('./tooling/maintenance/provision').then((module) => module.workshopRevalidationSmoke) },
    // Selection runs in the Workshop server graph over a Node database session.
    wikiPublication: {
      load: () => import('./tooling/wiki/provision').then((module) => module.workshopWikiPublication),
      conditions: ['react-server', 'workshop-node'],
    },
    wikiHistory: {
      load: () => import('./tooling/wiki/history-provision').then((module) => module.workshopWikiHistory),
      conditions: ['react-server', 'workshop-node'],
    },
    // The backfill reuses Draft storage codecs from the Editor server graph.
    entryContentBackfill: {
      load: () => import('./tooling/database/entry-content-backfill-provision').then((module) => module.workshopEntryContentBackfill),
      conditions: ['react-server'],
    },
  },
});
