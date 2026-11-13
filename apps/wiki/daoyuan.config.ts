import { defineApp } from '@daoyuan/app-manifest/declaration';
import { readWranglerWorkerNames } from '@daoyuan/workers-builds/wrangler-source';

/** What the `daoyuan` capabilities act on in the Wiki. */
export default defineApp({
  worker: {
    name: 'wiki',
    workers: readWranglerWorkerNames(import.meta.dirname),
    deploymentInput: 'cloudflare-env-file',
    artifact: 'dist/server',
    deploy: { load: () => import('./tooling/build/provision').then((module) => module.wikiDeploy) },
    runtimeEnvironment: { load: () => import('./tooling/runtime/provision').then((module) => module.wikiRuntimeEnvironment) },
    responseStore: true,
  },
  waf: {
    packageFilter: '@daoyuan/wiki',
    rulesets: {
      site: { load: () => import('./tooling/firewall/sync-site-firewall').then((module) => module.siteCloudflareWafScope) },
      applause: { load: () => import('./tooling/applause/cloudflare-waf-rules').then((module) => module.applauseCloudflareWafScope) },
    },
  },
  provides: {
    imageCache: { load: () => import('./tooling/cloudflare/provision').then((module) => module.wikiImageCache) },
  },
});
