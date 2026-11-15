import { describe, expect, it } from 'vitest';
import {
  adminAnnouncementPageCodec,
  adminAnnouncementQueryCodec,
  adminNotificationCodec,
  adminNotificationListCodec,
  formatAdminNotificationCursor,
  parseAdminNotificationCursor,
  createNotificationCommandCodec,
  deleteNotificationCommandCodec,
  deleteNotificationResultCodec,
  compareNotificationReminderFacts,
  editNotificationCommandCodec,
  getNotificationStage,
  notificationDetailsSchema,
  notificationErrorCodec,
  notificationFeedFrameSchema,
  notificationFeedRequestSchema,
  notificationUserFrameSchema,
  notificationUserRequestSchema,
  type NotificationReminderFacts,
} from '@daoyuan/notifications/contracts';

const id = 'f977b1b4-5efe-4ba4-bf23-6685e13d35a0';
const pollId = '843284cd-3b5a-4454-9d23-56638c8b05c1';
const firstOptionId = '5c177a1f-d03d-4398-860c-923803fcb4de';
const secondOptionId = '2d99a8dd-6b77-4d6c-8ddf-8e3e0646ba25';
const content = {
  title: 'Choose a theme', body: '**Please vote**', closesAt: 2_000,
  polls: [{ id: pollId, question: 'Which theme?', type: 'single' as const, options: [
    { id: firstOptionId, label: 'Moon' }, { id: secondOptionId, label: 'Sun' },
  ] }],
};
const admin = { ...content, id, audience: 'global' as const, publishedAt: 1_000, contentRevision: 1 };
const row = { id, title: content.title, audience: 'global' as const, pollCount: 1, publishedAt: 1_000, closesAt: content.closesAt, revision: 1 };
const details = { ...content, id, audience: 'global' as const, contentRevision: 1, currentStage: 1 as const, unread: true, participatedPolls: 0,
  polls: [{ ...content.polls[0], options: content.polls[0].options.map((option) => ({ ...option, votes: 0, rank: 1 })), selectedOptionIds: [], voterCount: 0 }],
};

const boundaries = [
  ['create command', createNotificationCommandCodec, { ...content, notificationId: id, audience: { type: 'personal', recipientDiscordId: '123456789012345678' } }],
  ['edit command', editNotificationCommandCodec, { ...content, expectedContentRevision: 1 }],
  ['delete command', deleteNotificationCommandCodec, { expectedContentRevision: 1 }],
  ['delete result', deleteNotificationResultCodec, { id }],
  ['admin details', adminNotificationCodec, admin],
  ['admin list', adminNotificationListCodec, { items: [{ id, title: content.title, audience: 'global' }], page: 0, hasMore: false }],
  ['error', notificationErrorCodec, { code: 'POLL_CLOSED' }],
  ['announcement query', adminAnnouncementQueryCodec, { search: '版本', polls: 'open', cursor: { publishedAt: 1_000, id } }],
  ['announcement page', adminAnnouncementPageCodec, {
    items: [{ id, title: content.title, sender: null, pollCount: 1, closesAt: 2_000, publishedAt: 1_000, edited: false }],
    total: 1, next: null, now: 1_500, tabs: { announcements: 1, personal: 0, senders: 0, pausedSenders: 0 },
  }],
] as const;

describe('notification boundary codecs', () => {
  it.each(boundaries)('reads the initial %s Envelope', (_name, codec, value) => {
    // DTO shapes belong here; shared Envelope framing is tested by its owner.
    const encoded = { schemaVersion: 1, data: value };
    expect(codec.decode(encoded).data).toEqual(value);
  });

  it('round-trips a list cursor through its URL form and refuses anything else', () => {
    const cursor = { publishedAt: 1_700_000_000_000, id };
    expect(parseAdminNotificationCursor(formatAdminNotificationCursor(cursor))).toEqual(cursor);
    for (const value of ['', '1700000000000', `x.${id}`, `-1.${id}`, `1.${id}.1`, '1.not-a-uuid-at-all-but-36-chars-long']) {
      expect(parseAdminNotificationCursor(value)).toBeNull();
    }
  });

  it('strips unknown fields from details, including recipient identity', () => {
    const parsed = notificationDetailsSchema.parse({ ...details, recipientDiscordId: '123456789012345678', recipient: 'private-account' });
    expect(parsed).toEqual(details);
  });

  it('requires a shared deadline only for voting notifications', () => {
    const base = { ...content, notificationId: id, audience: { type: 'global' } };
    expect(createNotificationCommandCodec.safeDecode({ schemaVersion: 1, data: { ...base, closesAt: null } }).success).toBe(false);
    expect(createNotificationCommandCodec.safeDecode({ schemaVersion: 1, data: { ...base, polls: [] } }).success).toBe(false);
    expect(createNotificationCommandCodec.safeDecode({ schemaVersion: 1, data: { ...base, polls: [], closesAt: null } }).success).toBe(true);
  });

  it('rejects duplicate poll/option identities and invalid transient Discord IDs', () => {
    const base = { ...content, notificationId: id, audience: { type: 'global' } };
    expect(createNotificationCommandCodec.safeDecode({ schemaVersion: 1, data: { ...base, polls: [content.polls[0], content.polls[0]] } }).success).toBe(false);
    expect(createNotificationCommandCodec.safeDecode({ schemaVersion: 1, data: { ...base, polls: [{ ...content.polls[0], options: [content.polls[0].options[0], content.polls[0].options[0]] }] } }).success).toBe(false);
    expect(createNotificationCommandCodec.safeDecode({ schemaVersion: 1, data: { ...base, audience: { type: 'personal', recipientDiscordId: 'invalid' } } }).success).toBe(false);
  });

  it('bounds authored text, page sizes and revision values without rewriting Unicode content', () => {
    const base = { ...content, notificationId: id, audience: { type: 'global' } };
    expect(createNotificationCommandCodec.safeDecode({ schemaVersion: 1, data: { ...base, title: 'x'.repeat(201) } }).success).toBe(false);
    expect(createNotificationCommandCodec.safeDecode({ schemaVersion: 1, data: { ...base, body: '\uD800' } }).success).toBe(false);
    expect(createNotificationCommandCodec.decode({ schemaVersion: 1, data: { ...base, body: '月亮 🌙' } }).data.body).toBe('月亮 🌙');
    expect(adminNotificationListCodec.safeDecode({ schemaVersion: 1, data: { items: Array.from({ length: 21 }, () => ({ id, title: 'x', audience: 'global' })), page: 0, hasMore: false } }).success).toBe(false);
    const vote = (fields: object) => notificationFeedRequestSchema.safeParse({ id: 1, op: 'vote', notificationId: id, vote: fields }).success;
    expect(vote({ contentRevision: 1, pollId, selectedOptionIds: [firstOptionId] })).toBe(true);
    expect(vote({ contentRevision: 0, pollId, selectedOptionIds: [firstOptionId] })).toBe(false);
    expect(vote({ contentRevision: 1, pollId, selectedOptionIds: [firstOptionId, firstOptionId] })).toBe(false);
    expect(notificationErrorCodec.safeDecode({ schemaVersion: 1, data: { code: 'ARBITRARY_EXCEPTION' } }).success).toBe(false);
  });

  it('carries bounded per-option illustrations with safe sources', () => {
    const illustrated = {
      ...content,
      polls: [{
        ...content.polls[0],
        options: content.polls[0].options.map((option, index) => ({
          ...option,
          images: [{ src: `https://media.example.com/theme-${index}-a.png` }, { src: `/assets/notifications/theme-${index}-b.png`, alt: 'Sketch' }],
        })),
      }],
    };
    const command = { ...illustrated, notificationId: id, audience: { type: 'global' } };
    const decoded = createNotificationCommandCodec.decode({ schemaVersion: 1, data: command });
    expect(decoded.data.polls[0]?.options[0]?.images).toEqual([
      { src: 'https://media.example.com/theme-0-a.png', alt: '' },
      { src: '/assets/notifications/theme-0-b.png', alt: 'Sketch' },
    ]);
    const illustratedDetails = {
      ...details,
      polls: [{ ...details.polls[0], options: details.polls[0].options.map((option, index) => ({ ...option, images: decoded.data.polls[0]?.options[index]?.images })) }],
    };
    expect(notificationDetailsSchema.parse(illustratedDetails).polls[0]?.options[1]?.images?.[0]?.alt).toBe('');

    const option = content.polls[0].options[0];
    const withImages = (images: unknown) => ({ schemaVersion: 1, data: { ...command, polls: [{ ...content.polls[0], options: [{ ...option, images }, content.polls[0].options[1]] }] } });
    for (const src of ['http://media.example.com/hotlink.png', '//media.example.com/scheme-relative.png', 'javascript:alert(1)', 'data:image/png;base64,AA==', 'https://media.example.com/a b.png', 'relative/path.png']) {
      expect(createNotificationCommandCodec.safeDecode(withImages([{ src }])).success).toBe(false);
    }
    expect(createNotificationCommandCodec.safeDecode(withImages(Array.from({ length: 9 }, (_, index) => ({ src: `https://media.example.com/${index}.png` })))).success).toBe(false);
    expect(createNotificationCommandCodec.safeDecode(withImages([{ src: 'https://media.example.com/same.png' }, { src: 'https://media.example.com/same.png' }])).success).toBe(false);
    expect(createNotificationCommandCodec.safeDecode(withImages([{ src: 'https://media.example.com/ok.png', alt: 'x'.repeat(201) }])).success).toBe(false);
  });

  it('accepts the socket frames each side exchanges and rejects unknown operations', () => {
    expect(notificationFeedFrameSchema.safeParse({ type: 'hello', rows: [{ ...row, participatedPolls: 0 }], next: null, now: 1 }).success).toBe(true);
    expect(notificationFeedFrameSchema.safeParse({ type: 'upsert', row }).success).toBe(true);
    expect(notificationFeedFrameSchema.safeParse({ type: 'res', id: 1, ok: false, code: 'POLL_CLOSED' }).success).toBe(true);
    expect(notificationFeedFrameSchema.safeParse({ type: 'res', id: 1, ok: false, code: 'ARBITRARY_EXCEPTION' }).success).toBe(false);
    expect(notificationFeedFrameSchema.safeParse({ type: 'unknown' }).success).toBe(false);
    expect(notificationUserFrameSchema.safeParse({ type: 'mark', mark: { id, readStage: 0, dismissed: false } }).success).toBe(true);
    expect(notificationUserFrameSchema.safeParse({ type: 'mark', mark: { id, readStage: 3, dismissed: false } }).success).toBe(false);
    expect(notificationUserRequestSchema.safeParse({ id: 1, op: 'read', notificationId: id, stage: 2 }).success).toBe(true);
    expect(notificationUserRequestSchema.safeParse({ id: 1, op: 'read', notificationId: id, stage: 3 }).success).toBe(false);
    expect(notificationUserRequestSchema.safeParse({ id: 1, op: 'vote', notificationId: id }).success).toBe(false);
  });
});

describe('reminder stage and order', () => {
  it('keeps ordinary notices at stage 1 and closes polls exactly at the cutoff', () => {
    expect(getNotificationStage(null, 9_999)).toBe(1);
    expect(getNotificationStage(2_000, 1_999)).toBe(1);
    expect(getNotificationStage(2_000, 2_000)).toBe(2);
  });

  it('orders open polls, other unread, then read, by reminder time with a stable ID tiebreak', () => {
    const facts = (name: string, fields: Partial<NotificationReminderFacts>): NotificationReminderFacts => ({
      id: name, voting: false, stage: 1, unread: false, publishedAt: 1_000, closesAt: null, ...fields,
    });
    const ordered = [
      facts('read-new', { publishedAt: 9_000 }),
      facts('unread-old', { unread: true, publishedAt: 2_000 }),
      facts('closed-results', { voting: true, stage: 2, unread: true, publishedAt: 1_000, closesAt: 5_000 }),
      facts('open-read', { voting: true, publishedAt: 500, closesAt: 9_999 }),
      facts('b-tie', { publishedAt: 3_000 }),
      facts('a-tie', { publishedAt: 3_000 }),
    ].sort(compareNotificationReminderFacts).map((item) => item.id);
    expect(ordered).toEqual(['open-read', 'closed-results', 'unread-old', 'read-new', 'a-tie', 'b-tie']);
  });
});
