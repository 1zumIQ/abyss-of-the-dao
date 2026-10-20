import { z } from 'zod';
import { wellFormedUnicodeTextSchema } from '@daoyuan/schema/text';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';

export const NOTIFICATION_PAGE_SIZE = 20;
export const NOTIFICATION_LIMITS = Object.freeze({
  title: 200,
  body: 40_000,
  question: 500,
  optionLabel: 200,
  optionImageSrc: 2_048,
  optionImageAlt: 200,
  optionImages: 8,
  polls: 10,
  options: 20,
});

export const notificationIdSchema = z.uuid();
export const notificationTimestampSchema = z.number().int().nonnegative().max(8_640_000_000_000_000);
export const notificationContentRevisionSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const notificationReadStageSchema = z.union([z.literal(1), z.literal(2)]);
export const notificationAudienceSchema = z.enum(['global', 'personal']);

function requiredText(max: number) {
  return wellFormedUnicodeTextSchema.trim().min(1).max(max);
}

export const notificationTitleSchema = requiredText(NOTIFICATION_LIMITS.title);

/* Option illustrations render on every app surface, so sources are restricted to
   https URLs or root-relative paths on the main-site origin. */
const notificationOptionImageSrcSchema = wellFormedUnicodeTextSchema.trim()
  .min(1)
  .max(NOTIFICATION_LIMITS.optionImageSrc)
  .refine((value) => {
    if (/\s|\\/.test(value)) return false;
    if (value.startsWith('/')) return !value.startsWith('//');
    try {
      return new URL(value).protocol === 'https:';
    } catch {
      return false;
    }
  }, { message: 'Option images require an https URL or a root-relative path' });

export const notificationOptionImageSchema = z.object({
  src: notificationOptionImageSrcSchema,
  alt: wellFormedUnicodeTextSchema.trim().max(NOTIFICATION_LIMITS.optionImageAlt).default(''),
});

const notificationOptionSchema = z.object({
  id: notificationIdSchema,
  label: requiredText(NOTIFICATION_LIMITS.optionLabel),
  images: z.array(notificationOptionImageSchema).max(NOTIFICATION_LIMITS.optionImages).optional(),
}).superRefine((option, context) => {
  const images = option.images ?? [];
  if (new Set(images.map((image) => image.src)).size !== images.length) {
    context.addIssue({ code: 'custom', path: ['images'], message: 'Image URLs must be unique within an option' });
  }
});

export const notificationPollSchema = z.object({
  id: notificationIdSchema,
  question: requiredText(NOTIFICATION_LIMITS.question),
  type: z.enum(['single', 'multiple']),
  options: z.array(notificationOptionSchema).min(2).max(NOTIFICATION_LIMITS.options),
}).superRefine((poll, context) => {
  if (new Set(poll.options.map((option) => option.id)).size !== poll.options.length) {
    context.addIssue({ code: 'custom', path: ['options'], message: 'Option IDs must be unique within a poll' });
  }
});

export const notificationContentSchema = z.object({
  title: notificationTitleSchema,
  body: wellFormedUnicodeTextSchema.max(NOTIFICATION_LIMITS.body),
  polls: z.array(notificationPollSchema).max(NOTIFICATION_LIMITS.polls),
  closesAt: notificationTimestampSchema.nullable(),
}).superRefine((content, context) => {
  if ((content.polls.length > 0) !== (content.closesAt !== null)) {
    context.addIssue({ code: 'custom', path: ['closesAt'], message: 'Only voting notifications require a deadline' });
  }
  if (new Set(content.polls.map((poll) => poll.id)).size !== content.polls.length) {
    context.addIssue({ code: 'custom', path: ['polls'], message: 'Poll IDs must be unique within a notification' });
  }
});

export const createNotificationCommandSchema = notificationContentSchema.safeExtend({
  notificationId: notificationIdSchema,
  audience: z.discriminatedUnion('type', [
    z.object({ type: z.literal('global') }),
    z.object({ type: z.literal('personal'), recipientDiscordId: z.string().regex(/^\d{17,20}$/) }),
  ]),
});

export const editNotificationCommandSchema = notificationContentSchema.safeExtend({
  expectedContentRevision: notificationContentRevisionSchema,
});
const deleteNotificationCommandSchema = z.object({
  expectedContentRevision: notificationContentRevisionSchema,
});
const deleteNotificationResultSchema = z.object({ id: notificationIdSchema });

export const notificationBallotSchema = z.object({
  pollId: notificationIdSchema,
  selectedOptionIds: z.array(notificationIdSchema).min(1).max(NOTIFICATION_LIMITS.options),
}).superRefine((ballot, context) => {
  if (new Set(ballot.selectedOptionIds).size !== ballot.selectedOptionIds.length) {
    context.addIssue({ code: 'custom', path: ['selectedOptionIds'], message: 'Selections must be unique' });
  }
});

export const voteNotificationCommandSchema = notificationBallotSchema.safeExtend({
  contentRevision: notificationContentRevisionSchema,
});
const readNotificationCommandSchema = z.object({ stage: notificationReadStageSchema });
const dismissNotificationCommandSchema = z.object({ dismissed: z.boolean() });
const dismissNotificationResultSchema = z.object({ id: notificationIdSchema, dismissed: z.boolean() });

const countSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const notificationRankedOptionSchema = notificationOptionSchema.extend({
  votes: countSchema,
  rank: z.number().int().min(1).max(NOTIFICATION_LIMITS.options),
});
export const notificationPollDetailsSchema = notificationPollSchema.safeExtend({
  options: z.array(notificationRankedOptionSchema).min(2).max(NOTIFICATION_LIMITS.options),
  selectedOptionIds: z.array(notificationIdSchema).max(NOTIFICATION_LIMITS.options),
  voterCount: countSchema,
});

export const notificationDetailsSchema = notificationContentSchema.safeExtend({
  id: notificationIdSchema,
  polls: z.array(notificationPollDetailsSchema).max(NOTIFICATION_LIMITS.polls),
  audience: notificationAudienceSchema,
  contentRevision: notificationContentRevisionSchema,
  currentStage: notificationReadStageSchema,
  unread: z.boolean(),
  participatedPolls: z.number().int().min(0).max(NOTIFICATION_LIMITS.polls),
});

export const notificationSummarySchema = z.object({
  id: notificationIdSchema,
  title: notificationTitleSchema,
  audience: notificationAudienceSchema,
  pollCount: z.number().int().min(0).max(NOTIFICATION_LIMITS.polls),
  currentStage: notificationReadStageSchema,
  unread: z.boolean(),
  participatedPolls: z.number().int().min(0).max(NOTIFICATION_LIMITS.polls),
  publishedAt: notificationTimestampSchema,
  closesAt: notificationTimestampSchema.nullable(),
});
export const notificationListQuerySchema = z.object({
  page: z.coerce.number().int().min(0).max(1_000_000).default(0),
});
export const notificationListSchema = z.object({
  items: z.array(notificationSummarySchema).max(NOTIFICATION_PAGE_SIZE),
  page: z.number().int().min(0).max(1_000_000),
  hasMore: z.boolean(),
  dismissedIds: z.array(notificationIdSchema).optional(),
});
const notificationUnreadCountSchema = z.object({ unreadCount: countSchema });

export const adminNotificationSchema = notificationContentSchema.safeExtend({
  id: notificationIdSchema,
  audience: notificationAudienceSchema,
  publishedAt: notificationTimestampSchema,
  contentRevision: notificationContentRevisionSchema,
});
const adminNotificationSummarySchema = notificationSummarySchema.pick({ id: true, title: true, audience: true });
export const adminNotificationListSchema = z.object({
  items: z.array(adminNotificationSummarySchema).max(NOTIFICATION_PAGE_SIZE),
  page: z.number().int().min(0).max(1_000_000),
  hasMore: z.boolean(),
});

export const notificationErrorCodeSchema = z.enum([
  'INVALID_REQUEST',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONTENT_REVISION_CONFLICT',
  'CREATE_INTENT_CONFLICT',
  'POLL_CLOSED',
  'POLL_OPEN',
  'INVALID_SELECTION',
  'INVALID_POLL_STRUCTURE',
  'DEADLINE_CHANGE_NOT_ALLOWED',
  'INVALID_READ_STAGE',
  'DISCOVERY_UPDATE_FAILED',
  'UNAVAILABLE',
]);
export const NOTIFICATION_ERROR_HTTP_STATUS = Object.freeze({
  INVALID_REQUEST: 400, UNAUTHENTICATED: 401, FORBIDDEN: 403, NOT_FOUND: 404,
  CONTENT_REVISION_CONFLICT: 409, CREATE_INTENT_CONFLICT: 409, POLL_CLOSED: 409, POLL_OPEN: 409,
  INVALID_SELECTION: 400, INVALID_POLL_STRUCTURE: 400, DEADLINE_CHANGE_NOT_ALLOWED: 400,
  INVALID_READ_STAGE: 400, DISCOVERY_UPDATE_FAILED: 503, UNAVAILABLE: 503,
} satisfies Record<z.infer<typeof notificationErrorCodeSchema>, number>);
export const notificationErrorSchema = z.object({ code: notificationErrorCodeSchema });
const notificationChangedSignalSchema = z.object({ type: z.literal('changed') });

// These are new lineages. V1 is the first writer and reader; future changes must
// retain reachable shipped bytes across storage and independent app deployments.
export const createNotificationCommandCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: createNotificationCommandSchema });
export const editNotificationCommandCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: editNotificationCommandSchema });
export const deleteNotificationCommandCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: deleteNotificationCommandSchema });
export const deleteNotificationResultCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: deleteNotificationResultSchema });
export const voteNotificationCommandCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: voteNotificationCommandSchema });
export const readNotificationCommandCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: readNotificationCommandSchema });
export const dismissNotificationCommandCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: dismissNotificationCommandSchema });
export const dismissNotificationResultCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: dismissNotificationResultSchema });
export const notificationDetailsCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: notificationDetailsSchema });
export const notificationListCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: notificationListSchema });
export const notificationUnreadCountCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: notificationUnreadCountSchema });
export const adminNotificationCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: adminNotificationSchema });
export const adminNotificationListCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: adminNotificationListSchema });
export const notificationErrorCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: notificationErrorSchema });
export const notificationChangedSignalCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: notificationChangedSignalSchema });

export type NotificationOptionImage = z.infer<typeof notificationOptionImageSchema>;
export type NotificationPoll = z.infer<typeof notificationPollSchema>;
export type NotificationContent = z.infer<typeof notificationContentSchema>;
export type CreateNotificationCommand = z.infer<typeof createNotificationCommandSchema>;
export type VoteNotificationCommand = z.infer<typeof voteNotificationCommandSchema>;
export type NotificationRankedOption = z.infer<typeof notificationRankedOptionSchema>;
export type NotificationPollDetails = z.infer<typeof notificationPollDetailsSchema>;
export type NotificationDetails = z.infer<typeof notificationDetailsSchema>;
export type NotificationSummary = z.infer<typeof notificationSummarySchema>;
export type NotificationList = z.infer<typeof notificationListSchema>;
export type AdminNotification = z.infer<typeof adminNotificationSchema>;
export type AdminNotificationList = z.infer<typeof adminNotificationListSchema>;
export type NotificationErrorCode = z.infer<typeof notificationErrorCodeSchema>;
export type NotificationReadStage = z.infer<typeof notificationReadStageSchema>;

/** Facts that place a notification in reminder order; each reader derives its own. */
export type NotificationReminderFacts = Readonly<{
  id: string;
  voting: boolean;
  stage: NotificationReadStage;
  unread: boolean;
  publishedAt: number;
  closesAt: number | null;
}>;

/** Open polls, other unread, then read; reminder time and ID order each tier. */
export function compareNotificationReminderFacts(
  left: NotificationReminderFacts,
  right: NotificationReminderFacts,
): number {
  const rank = (facts: NotificationReminderFacts) => ({
    tier: facts.voting && facts.stage === 1 ? 0 : facts.unread ? 1 : 2,
    reminderAt: facts.stage === 2 ? facts.closesAt ?? facts.publishedAt : facts.publishedAt,
  });
  const leftRank = rank(left);
  const rightRank = rank(right);
  return leftRank.tier - rightRank.tier
    || rightRank.reminderAt - leftRank.reminderAt
    || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
}

/** Durable Object name of the site-wide feed; Wiki owns it and Workshop binds it externally. */
export const NOTIFICATION_SHARED_FEED_NAME = 'site';

/** Native provider adapters add their platform's stub branding, without app-source imports. */
export interface AdminNotificationActorRpc {
  create(command: unknown): Promise<unknown>;
  edit(command: unknown): Promise<unknown>;
  remove(command: unknown): Promise<unknown>;
  adminGet(): Promise<unknown>;
}
export interface AdminNotificationFeedRpc {
  adminList(page: number): Promise<unknown>;
}
