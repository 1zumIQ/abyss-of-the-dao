// App delivery composition for agent-friendly publishing routes.
import 'server-only';

import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import {
  handleCharacterMarkdownRoute as handleCharacterRoute,
  handleLoreMarkdownRoute as handleLoreRoute,
  handleWorkshopEntryMarkdownRoute as handleWorkshopEntryRoute,
  type CharacterMarkdownParams,
  type LoreMarkdownParams,
  type WorkshopEntryMarkdownParams,
} from '@/platform/publishing/server/agent-markdown-routes';

export type { CharacterMarkdownParams, LoreMarkdownParams, WorkshopEntryMarkdownParams };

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

export function handleWorkshopEntryMarkdownRoute(
  params: Promise<WorkshopEntryMarkdownParams>,
  kind: WikiEntryKind,
) {
  return handleWorkshopEntryRoute(params, kind, isAgentFriendlyEnabled(process.env));
}
