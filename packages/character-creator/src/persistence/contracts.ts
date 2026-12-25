import * as z from 'zod';
import { OPENING_TEXT_MAX_LENGTH, openingEditableSchema } from '@daoyuan/domain/opening/contracts';
import { getOpeningEffectiveFortunes, getOpeningEffectiveSpiritRoot } from '@daoyuan/rules/opening';
import { openingDraftSchema } from '@daoyuan/domain/opening/draft';
import { openingCoreVersionSchema } from '@daoyuan/card-data/opening/contracts';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { createCurrentVersionedEnvelopeCodec, createEnvelopeSchema, createVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';

export const openingTargetSchema = z.object({
  avatar: z.string().min(1).max(1024), chatId: z.string().min(1).max(1024),
  characterName: z.string().min(1).max(1024), coreVersion: openingCoreVersionSchema,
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
export function openingWorldbookName(attemptId: string): string {
  return `道渊开局 · ${attemptId}`;
}

function hasPendingIdentity({ attemptId, worldbookName }: { attemptId: string; worldbookName: string }): boolean {
  return worldbookName === openingWorldbookName(attemptId);
}

// Older creators only understand a single-roll counter up to ten.
const legacyDraft = openingDraftSchema.extend({
  random: openingDraftSchema.shape.random.omit({ spiritRootTenUsed: true }).extend({
    spiritRootRolls: z.number().int().nonnegative().max(10),
  }),
});
const openingPendingSchemaV1 = z.object({
  attemptId: z.uuid(), target: openingTargetSchema.extend({
    cardManifestHash: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
  }),
  baseline: z.object({
    message: openingMessageSchema,
    worldbookName: z.string().nullable(), worldbookHash: z.string().nullable(),
    worldbook: jsonObjectSchema.nullable(),
  }),
  values: legacyDraft,
  firstText: z.string().min(1).max(OPENING_TEXT_MAX_LENGTH), worldbookName: z.string().min(1).max(1024),
}).refine(hasPendingIdentity,
  'Pending worldbook identity mismatch').refine((value) => value.baseline.worldbookName === null
  ? value.baseline.worldbook === null && value.baseline.worldbookHash === null
  : value.baseline.worldbook !== null && value.baseline.worldbookHash !== null,
  'Original worldbook snapshot is incomplete');
const openingSettingEntrySchema = z.object({ comment: z.string().min(1), content: z.string().min(1) });
export type OpeningSettingEntry = z.infer<typeof openingSettingEntrySchema>;
const openingPendingSchemaV2 = z.object({
  ...openingPendingSchemaV1.shape,
  target: openingTargetSchema,
  baseline: openingPendingSchemaV1.shape.baseline.pick({ message: true, worldbookName: true }),
  settingEntries: z.array(openingSettingEntrySchema).min(1),
}).refine(hasPendingIdentity, 'Pending worldbook identity mismatch');
export const openingMvuResultSchema = z.object({ statData: jsonObjectSchema, skipped: z.array(z.string()) });
const openingPendingSchemaV3 = openingPendingSchemaV2.extend({
  // null retains the shipped v1/v2 replacement semantics when recovering old attempts.
  mvu: openingMvuResultSchema.nullable(),
});
const openingSinglePendingSchema = openingPendingSchemaV3.extend({ layout: z.literal('single-message') });
const openingTwoPendingSchema = z.object({
  ...openingPendingSchemaV2.shape,
  layout: z.literal('two-message'),
  mvu: openingMvuResultSchema,
  firstText: openingPendingSchemaV2.shape.firstText.nullable(),
  setupText: z.string().min(1),
}).refine(hasPendingIdentity, 'Pending worldbook identity mismatch');
const legacyPending = z.discriminatedUnion('layout', [openingSinglePendingSchema, openingTwoPendingSchema]);
export const openingPendingSchema = z.discriminatedUnion('layout', [
  openingSinglePendingSchema.safeExtend({ values: openingDraftSchema }),
  openingTwoPendingSchema.safeExtend({ values: openingDraftSchema }),
]);
export type OpeningPending = z.output<typeof openingPendingSchema>;
export type OpeningSinglePending = Extract<OpeningPending, { layout: 'single-message' }>;
export type OpeningTwoPending = Extract<OpeningPending, { layout: 'two-message' }>;
const openingChatDraftSchemaV1 = z.object({
  values: legacyDraft, step: z.number().int().min(0).max(4),
  pending: openingPendingSchemaV1.nullable().default(null),
});
const openingChatDraftSchemaV2 = openingChatDraftSchemaV1.extend({
  pending: openingPendingSchemaV2.nullable().default(null),
});
const openingChatDraftSchemaV3 = openingChatDraftSchemaV1.extend({
  pending: openingPendingSchemaV3.nullable().default(null),
});
const openingChatDraftSchemaV4 = openingChatDraftSchemaV1.extend({
  pending: legacyPending.nullable().default(null),
});
/**
 * The editor's state between visits. A fixed first turn may still break the
 * format rules: Start and preset export enforce them, saving keeps the edits.
 */
const openingSavedDraftSchema = openingDraftSchema.extend({ opening: openingEditableSchema });
// V5 admits a fixed first turn that still breaks the format rules; v4 readers reject it.
const openingChatDraftSchemaV5 = openingChatDraftSchemaV4.extend({
  values: legacyDraft.extend({ opening: openingEditableSchema }),
});
const openingChatDraftSchema = openingChatDraftSchemaV4.extend({
  values: openingSavedDraftSchema, pending: openingPendingSchema.nullable().default(null),
});
export type OpeningChatDraft = z.infer<typeof openingChatDraftSchema>;
const chatDraftV4 = createEnvelopeSchema(4, openingChatDraftSchemaV4);
const chatDraftV5 = createEnvelopeSchema(5, openingChatDraftSchemaV5);
/** Opens the JSON prose a shipped v1 opening wrote as its guide. */
export const LEGACY_OPENING_SETTING_PREFIX = '本聊天开局设定（人物事实）：\n';
export const openingChatDraftCodec = createVersionedEnvelopeCodec({
  schemaVersion: 6, dataSchema: openingChatDraftSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    createEnvelopeSchema(1, openingChatDraftSchemaV1),
    createEnvelopeSchema(2, openingChatDraftSchemaV2),
    createEnvelopeSchema(3, openingChatDraftSchemaV3),
    chatDraftV4,
    chatDraftV5,
    createEnvelopeSchema(6, openingChatDraftSchema),
  ]),
  // Creator releases that read only v4 keep reading every draft v4 can hold.
  downlevel: [
    { schemaVersion: 4, envelopeSchema: chatDraftV4, lower: (data) => data },
    { schemaVersion: 5, envelopeSchema: chatDraftV5, lower: (data) => data },
  ],
  migrate: (stored): OpeningChatDraft => {
    if (stored.schemaVersion === 4 || stored.schemaVersion === 5) return stored.data;
    if (stored.schemaVersion === 3) return { ...stored.data,
      pending: stored.data.pending ? { ...stored.data.pending, layout: 'single-message' } : null };
    if (stored.schemaVersion === 2) return { ...stored.data,
      pending: stored.data.pending ? { ...stored.data.pending, layout: 'single-message', mvu: null } : null };
    if (!stored.data.pending) return { ...stored.data, pending: null };
    const pending = stored.data.pending;
    const draft = pending.values;
    // Shipped v1 reconstructed this exact JSON prose on every retry. Retain it only
    // for historical attempts, including books committed before pending cleanup.
    const settingText = `${LEGACY_OPENING_SETTING_PREFIX}${canonicalizeJson({
      protagonist: { ...draft.protagonist, spiritRoot: getOpeningEffectiveSpiritRoot(draft),
        fortunes: getOpeningEffectiveFortunes(draft) },
      companions: draft.companions,
    })}`;
    return { ...stored.data, pending: { ...pending, layout: 'single-message', mvu: null, settingEntries: [{ comment: '开局设定', content: settingText }] } };
  },
});
const recoveryV1 = z.object({ step: openingChatDraftSchema.shape.step, pending: legacyPending });
const recovery = recoveryV1.extend({ pending: openingPendingSchema });
const recoveryEnvelopeV1 = createEnvelopeSchema(1, recoveryV1);
export const openingRecoveryCodec = createVersionedEnvelopeCodec({
  schemaVersion: 2, dataSchema: recovery,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    recoveryEnvelopeV1, createEnvelopeSchema(2, recovery),
  ]),
  downlevel: [{ schemaVersion: 1, envelopeSchema: recoveryEnvelopeV1, lower: (data) => data }],
  migrate: (stored) => stored.data,
});
export const OPENING_OWNERSHIP_KEY = 'daoyuanOpening';
const openingOwnershipSchema = z.object({
  attemptId: z.uuid(), avatar: z.string().min(1), chatId: z.string().min(1),
});
// New book-level receipt survives normal entry editing and deletion.
export const openingWorldbookReceiptCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1, dataSchema: openingOwnershipSchema,
});
// Shipped entry-level ownership is read only for pending recovery; hashes no longer lock user content.
export const openingOwnershipCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: openingOwnershipSchema.extend({
    retainedHash: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
    settingHash: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
  }),
});
const openingStageReceiptSchema = z.object({ attemptId: z.uuid(), worldbookName: z.string().min(1) });
const openingCompletionSchema = openingStageReceiptSchema.extend({ layout: z.enum(['single-message', 'two-message']) });
export const openingCompletionCodec = createVersionedEnvelopeCodec({
  schemaVersion: 2,
  dataSchema: openingCompletionSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    createEnvelopeSchema(1, openingStageReceiptSchema),
    createEnvelopeSchema(2, openingCompletionSchema),
  ]),
  migrate: (stored) => ({ ...stored.data, layout: 'single-message' as const }),
});
export const OPENING_SETUP_KEY = 'daoyuanOpeningSetup';
export const OPENING_REPLY_KEY = 'daoyuanOpeningReply';
export const openingSetupReceiptCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1, dataSchema: openingStageReceiptSchema,
});
export const openingReplyReceiptCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1, dataSchema: openingStageReceiptSchema,
});
