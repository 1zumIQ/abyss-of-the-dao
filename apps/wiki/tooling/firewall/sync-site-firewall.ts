import { CLOUDFLARE_WAF_PHASES } from '@daoyuan/cloudflare-waf/rules';
import type { CloudflareWafSyncOptions } from '@daoyuan/cloudflare-waf/sync';
import {
  cloudflareWafToolkit,
} from './cloudflare-waf-rules';

export const WIKI_PACKAGE_FILTER = '@daoyuan/wiki';

export const siteCloudflareWafScope: CloudflareWafSyncOptions = {
  label: 'Site Cloudflare WAF',
  phases: [CLOUDFLARE_WAF_PHASES.redirect],
  toolkit: cloudflareWafToolkit,
};
