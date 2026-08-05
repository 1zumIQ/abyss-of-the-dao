import {
  createCloudflareWafClient as sharedCreateCloudflareWafClient,
  readWranglerAuthToken as sharedReadWranglerAuthToken,
  type CloudflareWafClient,
} from '@daoyuan/cloudflare-waf/waf-client';

export type { CloudflareWafClient };

const WORKSHOP_PACKAGE_FILTER = '@daoyuan/workshop';

export function createCloudflareWafClient(
  zoneId: string,
  token?: Promise<string>,
): CloudflareWafClient {
  return sharedCreateCloudflareWafClient(zoneId, {
    packageFilter: WORKSHOP_PACKAGE_FILTER,
    token,
  });
}

export function readWranglerAuthToken(): Promise<string> {
  return sharedReadWranglerAuthToken(WORKSHOP_PACKAGE_FILTER);
}
