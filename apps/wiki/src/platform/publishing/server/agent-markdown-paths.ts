import 'server-only';

import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import { absolutePublicUrl } from '@daoyuan/publishing/paths';
import { resolveMetadataBaseUrl } from './site-url';

/** The Markdown representation a page's metadata names, while agent-friendly publishing is enabled. */
export function agentMarkdownAlternate(path: `/md/${string}`): { 'text/markdown': string } | undefined {
  return isAgentFriendlyEnabled(process.env)
    ? { 'text/markdown': absolutePublicUrl(resolveMetadataBaseUrl(), path) }
    : undefined;
}
