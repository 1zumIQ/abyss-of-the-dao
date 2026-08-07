import {
  createCloudflareWafClient as sharedCreateCloudflareWafClient,
  readWranglerAuthToken as sharedReadWranglerAuthToken,
  type CloudflareWafClient,
} from '@daoyuan/cloudflare-waf/waf-client';

export type { CloudflareWafClient };

const WIKI_PACKAGE_FILTER = '@daoyuan/wiki';

export function createCloudflareWafClient(
  zoneId: string,
  token?: Promise<string>,
): CloudflareWafClient {
  return sharedCreateCloudflareWafClient(zoneId, {
    packageFilter: WIKI_PACKAGE_FILTER,
    token,
  });
}

export function readWranglerAuthToken(): Promise<string> {
  return sharedReadWranglerAuthToken(WIKI_PACKAGE_FILTER);
}
