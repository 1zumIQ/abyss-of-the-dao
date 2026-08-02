// App delivery composition for agent-friendly publishing routes.
import 'server-only';

import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import {
  generateCharacterMarkdownStaticParams as generateCharacterParams,
  generateLoreMarkdownStaticParams as generateLoreParams,
  handleCharacterMarkdownRoute as handleCharacterRoute,
  handleLoreMarkdownRoute as handleLoreRoute,
  type CharacterMarkdownParams,
  type LoreMarkdownParams,
} from '@/modules/catalog/publishing/server/agent-markdown-routes';

export type { CharacterMarkdownParams, LoreMarkdownParams };

export function generateCharacterMarkdownStaticParams() {
  return generateCharacterParams(isAgentFriendlyEnabled(process.env));
}

export function generateLoreMarkdownStaticParams() {
  return generateLoreParams(isAgentFriendlyEnabled(process.env));
}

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
