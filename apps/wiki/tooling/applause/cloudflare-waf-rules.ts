import { APPLAUSE_API_PATHS } from '@daoyuan/applause/protocol';
import { targetSiteHost, type Target } from '@daoyuan/cli/target';
import {
  CLOUDFLARE_WAF_PHASES,
  createCloudflareWafPlanner,
  wireStringSet,
  type CloudflareWafDesiredRule,
} from '@daoyuan/cloudflare-waf/rules';
import type { CloudflareWafSyncOptions } from '@daoyuan/cloudflare-waf/sync';

const hosts = {
  preview: targetSiteHost('preview'),
  production: targetSiteHost('production'),
};
const withTrailingSlash = (path: string) => [path, `${path}/`];
const { write, ...reads } = APPLAUSE_API_PATHS;
const writePaths = withTrailingSlash(write);
const readPaths = Object.values(reads).flatMap(withTrailingSlash);
const hostMatch = `http.host in ${wireStringSet([hosts.production, hosts.preview])}`;
const pathMatch = (paths: readonly string[]) => (
  `http.request.uri.path in ${wireStringSet([...paths].sort())}`
);

function emergencyRule(environment: Target): CloudflareWafDesiredRule {
  const label = environment === 'preview' ? 'Preview' : 'Production';
  return {
    ref: `daoyuan_wiki_applause_${environment}_emergency_stop`,
    phase: CLOUDFLARE_WAF_PHASES.custom,
    description: `Inactive emergency deny for ${label} applause API routes`,
    expression: `(http.host eq "${hosts[environment]}" and ${pathMatch([...writePaths, ...readPaths])})`,
    action: 'block',
    enabled: false,
  };
}

const emergencyRules = [emergencyRule('preview'), emergencyRule('production')];
const desiredRules = [
  {
    ref: 'daoyuan_wiki_applause_method_deny',
    phase: CLOUDFLARE_WAF_PHASES.custom,
    description: 'Deny unsupported methods only on deployed applause API routes',
    expression: `(${hostMatch} and ${pathMatch(writePaths)} and (not http.request.method in {"POST"})) or `
      + `(${hostMatch} and ${pathMatch(readPaths)} and (not http.request.method in {"GET" "HEAD"}))`,
    action: 'block',
    enabled: true,
  },
  ...emergencyRules,
] satisfies readonly CloudflareWafDesiredRule[];

// Legacy rate refs are outside structural sync. Retire live rules separately
// once the Worker bindings have been verified on the target.
export const applauseCloudflareWafScope: CloudflareWafSyncOptions = {
  label: 'Applause Cloudflare WAF',
  phases: [CLOUDFLARE_WAF_PHASES.custom],
  toolkit: createCloudflareWafPlanner(desiredRules, new Set(emergencyRules.map(({ ref }) => ref))),
};
