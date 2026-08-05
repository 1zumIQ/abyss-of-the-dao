import 'server-only';

import { parseFontOriginConfig } from '@/platform/fonts/config';

export function parseWikiProviderFontOriginConfig(
  environment: Readonly<Record<string, string | undefined>>,
) {
  return parseFontOriginConfig(environment, 'DAOYUAN_FONT_ORIGIN');
}
