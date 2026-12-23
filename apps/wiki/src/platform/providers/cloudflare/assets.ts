import 'server-only';

import { parseBareHttpOriginConfig } from '@/platform/assets/config';

export function parseWikiProviderAssetOriginConfig(
  environment: Readonly<Record<string, string | undefined>>,
) {
  return parseBareHttpOriginConfig(environment, 'DAOYUAN_ASSET_ORIGIN');
}
