import 'server-only';

import {
  parseAssetOriginConfig,
} from '@/platform/assets/config';

export function parseWikiProviderAssetOriginConfig(
  environment: Readonly<Record<string, string | undefined>>,
) {
  return parseAssetOriginConfig(
    environment,
    'NEXT_PUBLIC_ASSET_CDN_BASE_URL',
  );
}
