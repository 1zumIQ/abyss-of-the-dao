import 'server-only';

import { parseBareHttpOriginConfig } from '@/platform/assets/config';

export function parseWikiProviderFontOriginConfig(
  environment: Readonly<Record<string, string | undefined>>,
) {
  return parseBareHttpOriginConfig(environment, 'DAOYUAN_FONT_ORIGIN');
}
