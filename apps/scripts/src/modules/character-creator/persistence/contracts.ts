import { z } from 'zod';
import { openingDraftSchema } from '@daoyuan/catalog/opening/rules';
import { OPENING_CORE_VERSIONS } from '@daoyuan/catalog/versioning/cards';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';

export const openingTargetSchema = z.object({
  avatar: z.string().min(1).max(1024), chatId: z.string().min(1).max(1024),
  characterName: z.string().min(1).max(1024), coreVersion: z.enum(OPENING_CORE_VERSIONS),
  cardManifestHash: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
  messageId: z.literal(0), swipeId: z.number().int().min(0).max(1000),
});
export type OpeningTarget = z.infer<typeof openingTargetSchema>;
export const jsonObjectSchema = z.record(z.string(), z.json());
export const openingMessageSchema = z.object({
  mes: z.string(), is_user: z.boolean(), is_system: z.boolean().optional(),
  swipe_id: z.number().int().min(0).optional(), swipes: z.array(z.string()).optional(),
  variables: z.union([z.array(jsonObjectSchema), z.record(z.string(), jsonObjectSchema)]).optional(),
  extra: jsonObjectSchema.optional(),
}).catchall(z.json());
export const openingPendingSchema = z.object({
  attemptId: z.uuid(), target: openingTargetSchema,
  baseline: z.object({
    message: openingMessageSchema,
    worldbookName: z.string().nullable(), worldbookHash: z.string().nullable(),
    worldbook: jsonObjectSchema.nullable(),
  }),
  values: openingDraftSchema,
  firstText: z.string().min(1).max(16384), worldbookName: z.string().min(1).max(1024),
}).refine((value) => value.worldbookName === `道渊开局 · ${value.attemptId}`,
  '待提交世界书身份不一致').refine((value) => value.baseline.worldbookName === null
  ? value.baseline.worldbook === null && value.baseline.worldbookHash === null
  : value.baseline.worldbook !== null && value.baseline.worldbookHash !== null,
  '原世界书快照不完整');
export type OpeningPending = z.infer<typeof openingPendingSchema>;
export const openingChatDraftSchema = z.object({
  values: openingDraftSchema, step: z.number().int().min(0).max(4),
  pending: openingPendingSchema.nullable().default(null),
});
export type OpeningChatDraft = z.infer<typeof openingChatDraftSchema>;
export const openingChatDraftCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1, dataSchema: openingChatDraftSchema,
});
export const OPENING_OWNERSHIP_KEY = 'daoyuanOpening';
export const openingOwnershipCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({
    attemptId: z.uuid(), avatar: z.string().min(1), chatId: z.string().min(1),
    retainedHash: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
    settingHash: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
  }),
});
export const openingCompletionCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({ attemptId: z.uuid(), worldbookName: z.string().min(1) }),
});
