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

/** What the feed knows about one notice; only the browser can join it with read marks. */
export const notificationDetailResponseSchema = notificationContentSchema.safeExtend({
  id: notificationIdSchema,
  polls: z.array(notificationPollDetailsSchema).max(NOTIFICATION_LIMITS.polls),
  audience: notificationAudienceSchema,
  contentRevision: notificationContentRevisionSchema,
  participatedPolls: z.number().int().min(0).max(NOTIFICATION_LIMITS.polls),
});

export const notificationDetailsSchema = notificationDetailResponseSchema.safeExtend({
  currentStage: notificationReadStageSchema,
  unread: z.boolean(),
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

/** Rows per page of the administration lists; they page by cursor, newest publication first. */
export const NOTIFICATION_ADMIN_PAGE_SIZE = 50;
export const NOTIFICATION_ADMIN_SEARCH_MAX_CHARS = 128;

/** Position after the last row of a page, in publication order. */
export const adminNotificationCursorSchema = z.object({ publishedAt: notificationTimestampSchema, id: notificationIdSchema });
/** A list cursor in a URL: the publication time and the ID, joined by a dot. */
export function formatAdminNotificationCursor(cursor: AdminNotificationCursor): string {
  return `${cursor.publishedAt}.${cursor.id}`;
}

export function parseAdminNotificationCursor(value: string): AdminNotificationCursor | null {
  const match = /^(\d{1,16})\.([0-9a-f-]{36})$/u.exec(value);
  if (!match) return null;
  const parsed = adminNotificationCursorSchema.safeParse({ publishedAt: Number(match[1]), id: match[2] });
  return parsed.success ? parsed.data : null;
}

const adminNotificationSearchSchema = wellFormedUnicodeTextSchema.trim().max(NOTIFICATION_ADMIN_SEARCH_MAX_CHARS);
export const adminAnnouncementPollFilterSchema = z.enum(['all', 'open', 'ended', 'none']);

/** Row counts the tab bar shows beside each list. */
const adminNotificationTabsSchema = z.object({
  announcements: countSchema,
  personal: countSchema,
});

export const adminAnnouncementQuerySchema = z.object({
  search: adminNotificationSearchSchema,
  polls: adminAnnouncementPollFilterSchema,
  cursor: adminNotificationCursorSchema.nullable(),
});
const adminAnnouncementSchema = z.object({
  id: notificationIdSchema,
  title: notificationTitleSchema,
  pollCount: z.number().int().min(0).max(NOTIFICATION_LIMITS.polls),
  closesAt: notificationTimestampSchema.nullable(),
  publishedAt: notificationTimestampSchema,
  /** The content changed after publication. */
  edited: z.boolean(),
});
export const adminAnnouncementPageSchema = z.object({
  items: z.array(adminAnnouncementSchema).max(NOTIFICATION_ADMIN_PAGE_SIZE),
  /** Rows matching the search and filter, across every page. */
  total: countSchema,
  next: adminNotificationCursorSchema.nullable(),
  /** The Worker's clock, which decides whether a poll is open. */
  now: notificationTimestampSchema,
  tabs: adminNotificationTabsSchema,
});

export const adminMessageQuerySchema = z.object({
  cursor: adminNotificationCursorSchema.nullable(),
});
const adminMessageSchema = z.object({
  id: notificationIdSchema,
  title: notificationTitleSchema,
  publishedAt: notificationTimestampSchema,
});
export const adminMessagePageSchema = z.object({
  items: z.array(adminMessageSchema).max(NOTIFICATION_ADMIN_PAGE_SIZE),
  total: countSchema,
  next: adminNotificationCursorSchema.nullable(),
  now: notificationTimestampSchema,
  tabs: adminNotificationTabsSchema,
});

export const notificationErrorCodeSchema = z.enum([
  'INVALID_REQUEST',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONTENT_REVISION_CONFLICT',
  'POLL_CLOSED',
  'INVALID_SELECTION',
  'INVALID_POLL_STRUCTURE',
  'DEADLINE_CHANGE_NOT_ALLOWED',
  'UNAVAILABLE',
]);
export const NOTIFICATION_ERROR_HTTP_STATUS = Object.freeze({
  INVALID_REQUEST: 400, UNAUTHENTICATED: 401, FORBIDDEN: 403, NOT_FOUND: 404,
  CONTENT_REVISION_CONFLICT: 409, POLL_CLOSED: 409,
  INVALID_SELECTION: 400, INVALID_POLL_STRUCTURE: 400, DEADLINE_CHANGE_NOT_ALLOWED: 400,
  UNAVAILABLE: 503,
} satisfies Record<z.infer<typeof notificationErrorCodeSchema>, number>);
export const notificationErrorSchema = z.object({ code: notificationErrorCodeSchema });

// These are new lineages. V1 is the first writer and reader; future changes must
// retain reachable shipped bytes across storage and independent app deployments.
export const createNotificationCommandCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: createNotificationCommandSchema });
export const editNotificationCommandCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: editNotificationCommandSchema });
export const deleteNotificationCommandCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: deleteNotificationCommandSchema });
export const deleteNotificationResultCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: deleteNotificationResultSchema });
export const adminNotificationCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: adminNotificationSchema });
export const adminNotificationListCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: adminNotificationListSchema });
export const notificationErrorCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: notificationErrorSchema });
// Administration lists, added beside the shipped page-numbered list. The Worker keeps
// that list for Workshop deployments that still call it.
export const adminAnnouncementQueryCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: adminAnnouncementQuerySchema });
export const adminAnnouncementPageCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: adminAnnouncementPageSchema });
export const adminMessageQueryCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: adminMessageQuerySchema });
export const adminMessagePageCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: adminMessagePageSchema });

export type NotificationOptionImage = z.infer<typeof notificationOptionImageSchema>;
export type NotificationPoll = z.infer<typeof notificationPollSchema>;
export type NotificationContent = z.infer<typeof notificationContentSchema>;
export type CreateNotificationCommand = z.infer<typeof createNotificationCommandSchema>;
export type VoteNotificationCommand = z.infer<typeof voteNotificationCommandSchema>;
export type NotificationRankedOption = z.infer<typeof notificationRankedOptionSchema>;
export type NotificationPollDetails = z.infer<typeof notificationPollDetailsSchema>;
export type NotificationDetails = z.infer<typeof notificationDetailsSchema>;
export type NotificationSummary = z.infer<typeof notificationSummarySchema>;
export type AdminNotification = z.infer<typeof adminNotificationSchema>;
export type NotificationErrorCode = z.infer<typeof notificationErrorCodeSchema>;
export type AdminNotificationCursor = z.infer<typeof adminNotificationCursorSchema>;
export type AdminAnnouncementPollFilter = z.infer<typeof adminAnnouncementPollFilterSchema>;
export type AdminAnnouncementQuery = z.infer<typeof adminAnnouncementQuerySchema>;
export type AdminAnnouncementPage = z.infer<typeof adminAnnouncementPageSchema>;
export type AdminMessageQuery = z.infer<typeof adminMessageQuerySchema>;
export type AdminMessagePage = z.infer<typeof adminMessagePageSchema>;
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

export function getNotificationStage(closesAt: number | null, now: number): NotificationReadStage {
  return closesAt !== null && now >= closesAt ? 2 : 1;
}

/**
 * Socket protocol. The URL path carries its version: a breaking frame change
 * adds a new path, and tabs on an older build keep theirs until it is retired.
 */
export const NOTIFICATION_PATHS = Object.freeze({
  prefix: '/api/notifications',
  feed: '/api/notifications/v1/feed',
  user: '/api/notifications/v1/user',
  ticket: '/api/notifications/v1/ticket',
});
export const NOTIFICATION_SOCKET_PROTOCOL = 'notifications.v1';
export const NOTIFICATION_TICKET_PROTOCOL_PREFIX = 'ticket.';
/** Answered by the platform without waking the Durable Object. */
export const NOTIFICATION_PING = 'ping';
export const NOTIFICATION_PONG = 'pong';
export const NOTIFICATION_AUTH_CLOSE_CODE = 4401;
/** Newest rows in a hello. The badge and read state only cover this window. */
export const NOTIFICATION_WINDOW_SIZE = 100;
export const NOTIFICATION_MARK_LIMIT = 300;

export const notificationRowSchema = z.object({
  id: notificationIdSchema,
  title: notificationTitleSchema,
  audience: notificationAudienceSchema,
  pollCount: z.number().int().min(0).max(NOTIFICATION_LIMITS.polls),
  publishedAt: notificationTimestampSchema,
  closesAt: notificationTimestampSchema.nullable(),
  revision: notificationContentRevisionSchema,
});
const notificationFeedRowSchema = notificationRowSchema.extend({
  participatedPolls: z.number().int().min(0).max(NOTIFICATION_LIMITS.polls),
});
const notificationCursorSchema = z.object({ sortAt: notificationTimestampSchema, id: notificationIdSchema });
export const notificationFeedPageSchema = z.object({
  rows: z.array(notificationFeedRowSchema).max(NOTIFICATION_WINDOW_SIZE),
  next: notificationCursorSchema.nullable(),
  now: notificationTimestampSchema,
});
export const notificationMarkSchema = z.object({
  id: notificationIdSchema,
  readStage: z.union([z.literal(0), notificationReadStageSchema]),
  dismissed: z.boolean(),
});
export const notificationUserSnapshotSchema = z.object({
  marks: z.array(notificationMarkSchema).max(NOTIFICATION_MARK_LIMIT),
  now: notificationTimestampSchema,
});

const requestIdSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const notificationFeedRequestSchema = z.discriminatedUnion('op', [
  z.object({ id: requestIdSchema, op: z.literal('snapshot') }),
  z.object({ id: requestIdSchema, op: z.literal('page'), before: notificationCursorSchema }),
  z.object({ id: requestIdSchema, op: z.literal('detail'), notificationId: notificationIdSchema }),
  z.object({ id: requestIdSchema, op: z.literal('vote'), notificationId: notificationIdSchema, vote: voteNotificationCommandSchema }),
]);
export const notificationUserRequestSchema = z.discriminatedUnion('op', [
  z.object({ id: requestIdSchema, op: z.literal('snapshot') }),
  z.object({ id: requestIdSchema, op: z.literal('read'), notificationId: notificationIdSchema, stage: notificationReadStageSchema }),
  z.object({ id: requestIdSchema, op: z.literal('dismiss'), notificationId: notificationIdSchema, stage: notificationReadStageSchema }),
  z.object({ id: requestIdSchema, op: z.literal('restore'), notificationId: notificationIdSchema }),
]);

const notificationResponseFrameSchema = z.union([
  z.object({ type: z.literal('res'), id: requestIdSchema, ok: z.literal(true), data: z.unknown() }),
  z.object({
    type: z.literal('res'),
    id: requestIdSchema,
    ok: z.literal(false),
    code: notificationErrorCodeSchema,
    failureId: z.uuid().optional(),
  }),
]);
export const notificationFeedFrameSchema = z.union([
  notificationResponseFrameSchema,
  notificationFeedPageSchema.extend({ type: z.literal('hello') }),
  z.object({ type: z.literal('upsert'), row: notificationRowSchema }),
  z.object({ type: z.literal('remove'), id: notificationIdSchema }),
  z.object({ type: z.literal('voted'), id: notificationIdSchema, participatedPolls: z.number().int().min(0).max(NOTIFICATION_LIMITS.polls) }),
]);
export const notificationUserFrameSchema = z.union([
  notificationResponseFrameSchema,
  notificationUserSnapshotSchema.extend({ type: z.literal('hello') }),
  z.object({ type: z.literal('mark'), mark: notificationMarkSchema }),
]);
export const notificationTicketCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: z.object({ ticket: z.string().min(1).max(1_024) }) });

export type NotificationFeedRequest = z.infer<typeof notificationFeedRequestSchema>;
export type NotificationUserRequest = z.infer<typeof notificationUserRequestSchema>;
export type NotificationFeedFrame = z.infer<typeof notificationFeedFrameSchema>;
export type NotificationUserFrame = z.infer<typeof notificationUserFrameSchema>;
export type NotificationRow = z.infer<typeof notificationRowSchema>;
export type NotificationFeedPage = z.infer<typeof notificationFeedPageSchema>;
export type NotificationMark = z.infer<typeof notificationMarkSchema>;
export type NotificationUserSnapshot = z.infer<typeof notificationUserSnapshotSchema>;
export type NotificationDetailResponse = z.infer<typeof notificationDetailResponseSchema>;

/** Durable Object name of the site-wide feed. */
export const NOTIFICATION_SHARED_FEED_NAME = 'site';

