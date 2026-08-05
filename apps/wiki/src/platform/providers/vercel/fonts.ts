import 'server-only';

import { parseFontOriginConfig } from '@/platform/fonts/config';

export function parseWikiProviderFontOriginConfig(
  environment: Readonly<Record<string, string | undefined>>,
) {
  return parseFontOriginConfig(environment, 'NEXT_PUBLIC_FONT_CDN_BASE_URL');
}
