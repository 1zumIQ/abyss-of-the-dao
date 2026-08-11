import { describe, expect, it, vi } from 'vitest';

import { CLOUDFLARE_WAF_PHASES } from '@daoyuan/cloudflare-waf/rules';
import {
  createCloudflareWafSyncDependencies,
  syncCloudflareWafPhases,
  type CloudflareWafSyncDependencies,
} from '@daoyuan/cloudflare-waf/sync';

import { createCloudflareWafRules } from './cloudflare-waf-rules';
import { runSiteFirewallSync } from './sync-site-firewall';

vi.mock('@daoyuan/cloudflare-waf/sync', () => ({
  createCloudflareWafSyncDependencies: vi.fn(),
  syncCloudflareWafPhases: vi.fn(async () => undefined),
}));

const mockedSync = vi.mocked(syncCloudflareWafPhases);
const mockedDeps = vi.mocked(createCloudflareWafSyncDependencies);

describe('site firewall synchronization', () => {
  it('requires a zone id', async () => {
    await expect(runSiteFirewallSync(false, ' '))
      .rejects.toThrow('Cloudflare WAF sync requires --zone-id or CLOUDFLARE_ZONE_ID');
    expect(mockedSync).not.toHaveBeenCalled();
  });

  it('drives the shared sync with the site options', async () => {
    const deps: CloudflareWafSyncDependencies = {
      readPhase: vi.fn(),
      createPhase: vi.fn(),
      addRule: vi.fn(),
      updateRule: vi.fn(),
      log: vi.fn(),
    };

    await runSiteFirewallSync(true, 'zone-id', deps);

    expect(mockedSync).toHaveBeenCalledWith(true, deps, {
      label: 'Site Cloudflare WAF',
      phases: [CLOUDFLARE_WAF_PHASES.redirect],
      toolkit: expect.anything(),
    });
    expect(mockedDeps).not.toHaveBeenCalled();
    expect(createCloudflareWafRules()).toHaveLength(1);
  });

  it('builds wiki-scoped dependencies when none are injected', async () => {
    mockedDeps.mockReturnValue({
      readPhase: vi.fn(),
      createPhase: vi.fn(),
      addRule: vi.fn(),
      updateRule: vi.fn(),
      log: vi.fn(),
    });

    await runSiteFirewallSync(false, 'zone-id');

    expect(mockedDeps).toHaveBeenCalledWith('zone-id', '@daoyuan/wiki');
  });
});
