import 'server-only';

import {
  parseAssetOriginConfig,
} from '@/platform/assets/config';

export function parseWikiProviderAssetOriginConfig(
  environment: Readonly<Record<string, string | undefined>>,
) {
  return parseAssetOriginConfig(environment, 'DAOYUAN_ASSET_ORIGIN');
}
