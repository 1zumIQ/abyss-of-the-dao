import 'server-only';

import { z } from 'zod';
import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import {
  NOTIFICATION_LIMITS,
  notificationAudienceSchema,
  notificationBallotSchema,
  notificationContentRevisionSchema,
  notificationContentSchema,
  notificationIdSchema,
  notificationReadStageSchema,
  notificationTimestampSchema,
  notificationTitleSchema,
} from '@daoyuan/notifications/contracts';

const notificationAccountKeySchema = z.string().min(1).max(256);
const notificationLastReadStageSchema = z.union([z.literal(0), notificationReadStageSchema]);
const storedNotificationAudienceSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('global') }),
  z.object({ type: z.literal('personal'), recipientAccountKey: notificationAccountKeySchema }),
]);
const storedNotificationSchema = notificationContentSchema.safeExtend({
  id: notificationIdSchema,
  audience: storedNotificationAudienceSchema,
  publishedAt: notificationTimestampSchema,
  contentRevision: notificationContentRevisionSchema,
});
const notificationDiscoveryMetadataSchema = z.object({
  id: notificationIdSchema,
  title: notificationTitleSchema,
  audience: notificationAudienceSchema,
  publishedAt: notificationTimestampSchema,
  closesAt: notificationTimestampSchema.nullable(),
  pollCount: z.number().int().min(0).max(NOTIFICATION_LIMITS.polls),
  contentRevision: notificationContentRevisionSchema,
});
const storedNotificationBallotSchema = notificationBallotSchema.safeExtend({
  accountKey: notificationAccountKeySchema,
});

export const notificationDiscoveryMetadataCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: notificationDiscoveryMetadataSchema });
export const storedNotificationBallotCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: storedNotificationBallotSchema });
export const participatedPollsCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.number().int().min(0).max(NOTIFICATION_LIMITS.polls),
});

export const accountRequestCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({ accountKey: notificationAccountKeySchema }),
});
export const connectionAttachmentCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({
    accountKey: notificationAccountKeySchema,
    expiresAt: notificationTimestampSchema,
  }),
});
export const notificationOwnerCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({
    initialFingerprint: z.string().regex(/^[0-9a-f]{64}$/u),
    notification: storedNotificationSchema,
  }),
});
// Retain only the target and routing metadata needed to finish a retried delete.
// This is a separate lineage; existing owner/ballot bytes keep their v1 readers.
export const notificationDeletionCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({
    id: notificationIdSchema,
    audience: storedNotificationAudienceSchema,
    contentRevision: notificationContentRevisionSchema,
  }),
});
const readRecordSchema = z.object({
  notificationId: notificationIdSchema,
  stage: notificationLastReadStageSchema,
});
const discoveryQuerySchema = z.object({
  offset: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  now: notificationTimestampSchema,
});
export const discoveryQueryCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: discoveryQuerySchema });
export const feedDiscoveryQueryCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: discoveryQuerySchema.extend({ reads: z.array(readRecordSchema) }),
});
export const discoveryPageCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({ items: z.array(notificationDiscoveryMetadataSchema) }),
});
export const inboxUnreadStateCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({
    reads: z.array(readRecordSchema),
    unreadCount: z.number().int().nonnegative(),
  }),
});
export const inboxListViewCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({
    items: z.array(notificationDiscoveryMetadataSchema),
    reads: z.array(readRecordSchema),
    dismissals: z.array(notificationIdSchema).optional(),
  }),
});
export const acknowledgeCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({ notificationId: notificationIdSchema, stage: notificationReadStageSchema }),
});
export const readStageCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: notificationLastReadStageSchema,
});
export const unreadCountQueryCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({
    now: notificationTimestampSchema,
    reads: z.array(readRecordSchema),
  }),
});
export const unreadCountCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.number().int().nonnegative(),
});
/** Current global reminder stages, relayed unchanged to the account Inbox. */
export const unreadTargetsCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({
    now: notificationTimestampSchema,
    notifications: z.array(z.object({
      notificationId: notificationIdSchema,
      stage: notificationReadStageSchema,
    })),
  }),
});
export const referenceLookupCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({ id: notificationIdSchema }),
});
export const referenceExistsCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.boolean(),
});

export interface FeedRpc {
  discovery(input: unknown): Promise<unknown>;
  unreadTargets(now: number): Promise<unknown>;
  contains(input: unknown): Promise<unknown>;
}
export interface InboxRpc {
  listView(input: unknown): Promise<unknown>;
  countUnread(input: unknown): Promise<unknown>;
  contains(input: unknown): Promise<unknown>;
  clearDismissed(notificationId: string): Promise<void>;
}
export interface NotificationRpc {
  details(account: unknown): Promise<unknown>;
  participation(account: unknown): Promise<unknown>;
  vote(account: unknown, command: unknown): Promise<unknown>;
  acknowledge(account: unknown, command: unknown): Promise<unknown>;
  dismiss(account: unknown): Promise<unknown>;
}
/** Durable Object name of an account inbox; its ID string is the persisted account key. */
export function notificationInboxName(discordId: string): string {
  return `discord:${discordId}`;
}

/** A notification is visible through the site feed or the account's own inbox. */
export async function hasVisibleNotificationReference(feed: FeedRpc, inbox: InboxRpc, id: string): Promise<boolean> {
  const lookup = referenceLookupCodec.encode({ id });
  const [global, personal] = await Promise.all([feed.contains(lookup), inbox.contains(lookup)]);
  return referenceExistsCodec.decode(global).data || referenceExistsCodec.decode(personal).data;
}

/** @public The `cloudflare:workers` env declaration names it through `import()`. */
export type NotificationNamespace<Stub> = Readonly<{
  getByName(name: string): Stub;
}>;
export type NotificationBindings = Readonly<{
  SharedFeedActor: NotificationNamespace<FeedRpc>;
  accountKey(subject: string): string;
  inbox(accountKey: string): InboxRpc;
  NotificationActor: NotificationNamespace<NotificationRpc>;
}>;

export type NotificationLastReadStage = z.infer<typeof notificationLastReadStageSchema>;
export type StoredNotification = z.infer<typeof storedNotificationSchema>;
export type NotificationDiscoveryMetadata = z.infer<typeof notificationDiscoveryMetadataSchema>;
export type StoredNotificationBallot = z.infer<typeof storedNotificationBallotSchema>;
