import 'server-only';

import { resolveMetadataBaseUrl } from './site-url';
import { absolutePublicUrl } from '@daoyuan/publishing/paths';

export function absoluteAgentUrl(path: string): string {
  return absolutePublicUrl(resolveMetadataBaseUrl(), path);
}
