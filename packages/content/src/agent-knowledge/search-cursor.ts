import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  agentKnowledgeSearchCursorSchema,
  agentKnowledgeSearchInputSchema,
  type AgentKnowledgeSearchInput,
} from './contracts';

const cursorDataSchema = z.object({
  ...agentKnowledgeSearchInputSchema.shape,
  scope: agentKnowledgeSearchInputSchema.shape.scope.removeDefault(),
  version: agentKnowledgeSearchInputSchema.shape.version.removeDefault(),
  limit: agentKnowledgeSearchInputSchema.shape.limit.removeDefault(),
  offset: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  searchRevision: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
  resources: z.array(z.object({
    scope: z.enum(['characters', 'lore']),
    generatedAt: z.string().min(1).max(128),
    provider: z.enum(['orama', 'substring']),
  })).min(1).max(2),
}).refine((value) => {
  const scopes = value.scope === 'all' ? ['characters', 'lore'] : [value.scope];
  return value.offset % value.limit === 0
    && value.resources.length === scopes.length
    && value.resources.every((resource, index) => resource.scope === scopes[index]);
}, { message: 'Invalid Wiki search continuation' });

const cursorCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: cursorDataSchema,
});
const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
const utf8Encoder = new TextEncoder();

export type AgentKnowledgeSearchCursor = z.output<typeof cursorDataSchema>;

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

/** An opaque continuation, not an authorization token or a persisted session. */
export function encodeAgentKnowledgeSearchCursor(data: AgentKnowledgeSearchCursor): string {
  return agentKnowledgeSearchCursorSchema.parse(
    base64url(utf8Encoder.encode(cursorCodec.encodeJson(data))),
  );
}

export function decodeAgentKnowledgeSearchCursor(value: string): AgentKnowledgeSearchCursor {
  agentKnowledgeSearchCursorSchema.parse(value);
  const binary = atob(value.replaceAll('-', '+').replaceAll('_', '/'));
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  if (base64url(bytes) !== value) throw new TypeError('Invalid Wiki search continuation');
  return cursorCodec.decodeJson(utf8Decoder.decode(bytes)).data;
}

export function matchesAgentKnowledgeSearchCursor(
  cursor: AgentKnowledgeSearchCursor,
  input: AgentKnowledgeSearchInput,
): boolean {
  return cursor.query === input.query
    && cursor.scope === input.scope
    && cursor.version === input.version
    && cursor.limit === input.limit;
}
