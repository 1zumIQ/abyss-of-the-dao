import {
  GENDERS,
  REALM_TIERS,
  WORLDS,
} from '@daoyuan/catalog/character/domain/contracts';
import { LORE_CATEGORIES } from '@daoyuan/catalog/lore/domain';
import {
  DEFAULT_VERSION_KEY,
  PUBLISHED_VERSION_KEYS,
} from '@daoyuan/catalog/versioning/policy';
import {
  createCurrentVersionedEnvelopeCodec,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { isAgentKnowledgeCanonicalPath } from './paths';

export const AGENT_KNOWLEDGE_SCHEMA_VERSION = 1 as const;
export const AGENT_KNOWLEDGE_SEARCH_PAGE_SCHEMA_VERSION = 2 as const;
export const AGENT_KNOWLEDGE_SCOPES = [
  'characters',
  'lore',
  'all',
] as const;
export const AGENT_KNOWLEDGE_DEFAULT_LIMIT = 5 as const;
export const AGENT_KNOWLEDGE_MAX_LIMIT = 10 as const;
export const AGENT_KNOWLEDGE_ERROR_CODES = [
  'INVALID_REQUEST',
  'NOT_AVAILABLE',
  'STALE_RESOURCE',
  'PROVIDER_UNAVAILABLE',
] as const;

const querySchema = z.string()
  .trim()
  .normalize('NFC')
  .min(1)
  .max(200);
const versionSchema = z.enum(PUBLISHED_VERSION_KEYS);
const canonicalPathSchema = z.string().refine(
  isAgentKnowledgeCanonicalPath,
  { message: 'Expected a published canonical Wiki knowledge path' },
);
const publicTextSchema = z.string().max(4_096);
const publicTextArraySchema = z.array(publicTextSchema).max(128);

export const agentKnowledgeSearchInputSchema = z.strictObject({
  query: querySchema.describe('Character name, alias or lore keyword.'),
  scope: z.enum(AGENT_KNOWLEDGE_SCOPES).default('all')
    .describe('Search characters, lore or both.'),
  version: versionSchema.default(DEFAULT_VERSION_KEY)
    .describe('Published version to search; defaults to the site version.'),
  limit: z.number().int().min(1).max(AGENT_KNOWLEDGE_MAX_LIMIT)
    .default(AGENT_KNOWLEDGE_DEFAULT_LIMIT)
    .describe('Maximum number of search results to return.'),
});

export const agentKnowledgeSearchCursorSchema = z.string()
  .min(1).max(4_096).regex(/^[A-Za-z0-9_-]+$/u);

export const agentKnowledgeSearchPageInputSchema = agentKnowledgeSearchInputSchema.extend({
  cursor: agentKnowledgeSearchCursorSchema.optional()
    .describe('Continue with nextCursor from the previous page; keep query, scope, version and limit unchanged.'),
});

export const agentKnowledgeReadInputSchema = z.strictObject({
  canonicalPath: canonicalPathSchema.describe(
    'Canonical detail path for a published character or lore entry: /<version>/characters/<name> or /<version>/lore/<category>/<entry>. Use canonical encoding without a domain, query or fragment. Supply a valid known path or obtain it from Wiki search results.',
  ),
});

const commonResultShape = {
  title: publicTextSchema.min(1),
  version: versionSchema,
  canonicalPath: canonicalPathSchema,
} as const;

export const agentKnowledgeCharacterResultSchema = z.strictObject({
  kind: z.literal('character'),
  ...commonResultShape,
  aliases: publicTextArraySchema,
  affiliation: publicTextSchema,
  affiliations: publicTextArraySchema.optional(),
  gender: z.enum(GENDERS),
  world: z.enum(WORLDS),
  realm: publicTextSchema,
  realmTier: z.enum(REALM_TIERS),
});

export const agentKnowledgeLoreResultSchema = z.strictObject({
  kind: z.literal('lore'),
  ...commonResultShape,
  category: z.enum(LORE_CATEGORIES),
  keys: publicTextArraySchema,
});

export const agentKnowledgeResultSchema = z.discriminatedUnion('kind', [
  agentKnowledgeCharacterResultSchema,
  agentKnowledgeLoreResultSchema,
]);

const agentKnowledgeSearchResponseDataSchema = z.strictObject({
  query: querySchema,
  scope: z.enum(AGENT_KNOWLEDGE_SCOPES),
  version: versionSchema,
  results: z.array(agentKnowledgeResultSchema).max(AGENT_KNOWLEDGE_MAX_LIMIT),
});
const agentKnowledgeSearchResponseSchema = z.strictObject({
  schemaVersion: z.literal(AGENT_KNOWLEDGE_SCHEMA_VERSION),
  data: agentKnowledgeSearchResponseDataSchema,
});

export const agentKnowledgeSearchResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: AGENT_KNOWLEDGE_SCHEMA_VERSION,
  dataSchema: agentKnowledgeSearchResponseDataSchema,
  persistedSchema: agentKnowledgeSearchResponseSchema,
  migrate: (persisted) => persisted.data,
});

// V1 remains a bounded, non-paginated HTTP contract for shipped clients. A V1
// result cannot be migrated to a complete page because its total is unknown.
export const agentKnowledgeSearchPageResponseCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: AGENT_KNOWLEDGE_SEARCH_PAGE_SCHEMA_VERSION,
  dataSchema: z.object({
    ...agentKnowledgeSearchResponseDataSchema.shape,
    total: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    nextCursor: agentKnowledgeSearchCursorSchema.nullable(),
  }),
});

const agentKnowledgeReadResponseDataSchema = z.strictObject({
  canonicalPath: canonicalPathSchema,
  markdown: z.string(),
});
const agentKnowledgeReadResponseSchema = z.strictObject({
  schemaVersion: z.literal(AGENT_KNOWLEDGE_SCHEMA_VERSION),
  data: agentKnowledgeReadResponseDataSchema,
});

export const agentKnowledgeReadResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: AGENT_KNOWLEDGE_SCHEMA_VERSION,
  dataSchema: agentKnowledgeReadResponseDataSchema,
  persistedSchema: agentKnowledgeReadResponseSchema,
  migrate: (persisted) => persisted.data,
});

const agentKnowledgeErrorResponseDataSchema = z.strictObject({
  error: z.strictObject({
    code: z.enum(AGENT_KNOWLEDGE_ERROR_CODES),
    message: z.string().min(1).max(500),
  }),
});
const agentKnowledgeErrorResponseSchema = z.strictObject({
  schemaVersion: z.literal(AGENT_KNOWLEDGE_SCHEMA_VERSION),
  data: agentKnowledgeErrorResponseDataSchema,
});

export const agentKnowledgeErrorResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: AGENT_KNOWLEDGE_SCHEMA_VERSION,
  dataSchema: agentKnowledgeErrorResponseDataSchema,
  persistedSchema: agentKnowledgeErrorResponseSchema,
  migrate: (persisted) => persisted.data,
});

export type AgentKnowledgeScope = (typeof AGENT_KNOWLEDGE_SCOPES)[number];
export type AgentKnowledgeErrorCode = (typeof AGENT_KNOWLEDGE_ERROR_CODES)[number];
export type AgentKnowledgeSearchInput = z.output<typeof agentKnowledgeSearchInputSchema>;
export type AgentKnowledgeSearchPageInput = z.output<typeof agentKnowledgeSearchPageInputSchema>;
export type AgentKnowledgeReadInput = z.output<typeof agentKnowledgeReadInputSchema>;
export type AgentKnowledgeCharacterResult = z.infer<
  typeof agentKnowledgeCharacterResultSchema
>;
export type AgentKnowledgeLoreResult = z.infer<typeof agentKnowledgeLoreResultSchema>;
export type AgentKnowledgeResult = z.infer<typeof agentKnowledgeResultSchema>;
export type AgentKnowledgeSearchResponse = z.infer<
  typeof agentKnowledgeSearchResponseSchema
>;
export type AgentKnowledgeSearchPageResponse = ReturnType<
  typeof agentKnowledgeSearchPageResponseCodec.decode
>;
export type AgentKnowledgeReadResponse = z.infer<typeof agentKnowledgeReadResponseSchema>;
export type AgentKnowledgeErrorResponse = z.infer<typeof agentKnowledgeErrorResponseSchema>;
