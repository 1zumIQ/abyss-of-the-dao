import { CLOUDFLARE_WAF_PHASES } from '@daoyuan/cloudflare-waf/rules';
import type { WafEmergencyProvision, WafRuleset } from '@daoyuan/app-manifest/provisions';

import { cloudflareWafToolkit } from './cloudflare-waf-rules';
import { setWorkshopArtifactCloudflareEmergency } from './set-artifact-emergency';

/** The Workshop artifact ruleset, for `waf plan|apply --ruleset artifact`. */
export const artifactRuleset: WafRuleset = {
  label: 'Workshop artifact Cloudflare WAF',
  // Live legacy rate rules are retired separately after Worker verification.
  phases: [CLOUDFLARE_WAF_PHASES.custom],
  toolkit: cloudflareWafToolkit,
};

/** The per-target artifact emergency stop, for `waf emergency --ruleset artifact`. */
export const artifactEmergency = {
  set: setWorkshopArtifactCloudflareEmergency,
} satisfies WafEmergencyProvision;
