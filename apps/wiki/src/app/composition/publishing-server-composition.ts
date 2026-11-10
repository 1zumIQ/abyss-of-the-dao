// App delivery composition for agent-friendly publishing routes.
import 'server-only';

import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import {
  handleCharacterMarkdownRoute as handleCharacterRoute,
  handleLoreMarkdownRoute as handleLoreRoute,
  type CharacterMarkdownParams,
  type LoreMarkdownParams,
} from '@/platform/publishing/server/agent-markdown-routes';

export type { CharacterMarkdownParams, LoreMarkdownParams };

export function handleCharacterMarkdownRoute(
  params: Promise<CharacterMarkdownParams>,
  mode: 'direct' | 'negotiated',
) {
  return handleCharacterRoute(params, mode, isAgentFriendlyEnabled(process.env));
}

export function handleLoreMarkdownRoute(
  params: Promise<LoreMarkdownParams>,
  mode: 'direct' | 'negotiated',
) {
  return handleLoreRoute(params, mode, isAgentFriendlyEnabled(process.env));
}
