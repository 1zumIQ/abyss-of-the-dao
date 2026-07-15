import 'server-only';

import { isAgentFriendlyEnabled } from '@/config/agent-friendly.cjs';
import {
  generateCharacterMarkdownStaticParams as generateCharacterParams,
  generateLoreMarkdownStaticParams as generateLoreParams,
  handleCharacterMarkdownRoute as handleCharacterRoute,
  handleLoreMarkdownRoute as handleLoreRoute,
  type CharacterMarkdownParams,
  type LoreMarkdownParams,
} from '@/modules/catalog/publishing/server';

export type { CharacterMarkdownParams, LoreMarkdownParams };

export function generateCharacterMarkdownStaticParams() {
  return generateCharacterParams(isAgentFriendlyEnabled());
}

export function generateLoreMarkdownStaticParams() {
  return generateLoreParams(isAgentFriendlyEnabled());
}

export function handleCharacterMarkdownRoute(
  params: Promise<CharacterMarkdownParams>,
  mode: 'direct' | 'negotiated',
) {
  return handleCharacterRoute(params, mode, isAgentFriendlyEnabled());
}

export function handleLoreMarkdownRoute(
  params: Promise<LoreMarkdownParams>,
  mode: 'direct' | 'negotiated',
) {
  return handleLoreRoute(params, mode, isAgentFriendlyEnabled());
}
