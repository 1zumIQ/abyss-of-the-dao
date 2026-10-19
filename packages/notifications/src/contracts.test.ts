import { describe, expect, it } from 'vitest';
import {
  adminNotificationCodec,
  adminNotificationListCodec,
  createNotificationCommandCodec,
  deleteNotificationCommandCodec,
  deleteNotificationResultCodec,
  dismissNotificationCommandCodec,
  dismissNotificationResultCodec,
  editNotificationCommandCodec,
  notificationChangedSignalCodec,
  notificationDetailsCodec,
  notificationErrorCodec,
  notificationListCodec,
  notificationUnreadCountCodec,
  readNotificationCommandCodec,
  voteNotificationCommandCodec,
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
const summary = { id, title: content.title, audience: 'global' as const, pollCount: 1, currentStage: 1 as const, unread: true, participatedPolls: 0, publishedAt: 1_000, closesAt: content.closesAt };
const details = { ...content, id, audience: 'global' as const, contentRevision: 1, currentStage: 1 as const, unread: true, participatedPolls: 0,
  polls: [{ ...content.polls[0], options: content.polls[0].options.map((option) => ({ ...option, votes: 0, rank: 1 })), selectedOptionIds: [], voterCount: 0 }],
};

const boundaries = [
  ['create command', createNotificationCommandCodec, { ...content, notificationId: id, audience: { type: 'personal', recipientDiscordId: '123456789012345678' } }],
  ['edit command', editNotificationCommandCodec, { ...content, expectedContentRevision: 1 }],
  ['delete command', deleteNotificationCommandCodec, { expectedContentRevision: 1 }],
  ['delete result', deleteNotificationResultCodec, { id }],
  ['vote command', voteNotificationCommandCodec, { contentRevision: 1, pollId, selectedOptionIds: [firstOptionId] }],
  ['read command', readNotificationCommandCodec, { stage: 2 }],
  ['dismiss command', dismissNotificationCommandCodec, { dismissed: true }],
  ['dismiss result', dismissNotificationResultCodec, { id, dismissed: false }],
  ['details', notificationDetailsCodec, details],
  ['list', notificationListCodec, { items: [summary], page: 0, hasMore: false }],
  ['unread count', notificationUnreadCountCodec, { unreadCount: 1 }],
  ['admin details', adminNotificationCodec, admin],
  ['admin list', adminNotificationListCodec, { items: [{ id, title: content.title, audience: 'global' }], page: 0, hasMore: false }],
  ['error', notificationErrorCodec, { code: 'POLL_CLOSED' }],
  ['change signal', notificationChangedSignalCodec, { type: 'changed' }],
] as const;

describe('notification boundary codecs', () => {
  it.each(boundaries)('reads the initial %s Envelope', (_name, codec, value) => {
    // DTO shapes belong here; shared Envelope framing is tested by its owner.
    const encoded = { schemaVersion: 1, data: value };
    expect(codec.decode(encoded).data).toEqual(value);
  });

  it('uses the owning encoder and strips unknown public fields including recipient identity', () => {
    const encoded = notificationDetailsCodec.encode(details);
    expect(notificationDetailsCodec.decodeJson(notificationDetailsCodec.encodeJson(details))).toEqual(encoded);
    const parsed = notificationDetailsCodec.decode({
      ...encoded,
      ignored: true,
      data: { ...details, recipientDiscordId: '123456789012345678', recipientAccountKey: 'private-account' },
    });
    expect(parsed).toEqual(encoded);
  });

  it('reads earlier list responses without dismissal state and carries current account dismissals', () => {
    const legacy = { schemaVersion: 1, data: { items: [], page: 0, hasMore: false } };
    expect(notificationListCodec.decode(legacy).data).toEqual({ items: [], page: 0, hasMore: false });
    const current = { items: [summary], page: 0, hasMore: false, dismissedIds: [id] };
    expect(notificationListCodec.decode(notificationListCodec.encode(current)).data).toEqual(current);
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
    expect(notificationListCodec.safeDecode({ schemaVersion: 1, data: { items: Array.from({ length: 21 }, () => summary), page: 0, hasMore: false } }).success).toBe(false);
    expect(voteNotificationCommandCodec.safeDecode({ schemaVersion: 1, data: { contentRevision: 0, pollId, selectedOptionIds: [firstOptionId] } }).success).toBe(false);
    expect(voteNotificationCommandCodec.safeDecode({ schemaVersion: 1, data: { contentRevision: 1, pollId, selectedOptionIds: [firstOptionId, firstOptionId] } }).success).toBe(false);
    expect(notificationErrorCodec.safeDecode({ schemaVersion: 1, data: { code: 'ARBITRARY_EXCEPTION' } }).success).toBe(false);
    expect(notificationUnreadCountCodec.safeDecode({ schemaVersion: 1, data: { unreadCount: -1 } }).success).toBe(false);
    expect(notificationChangedSignalCodec.encode({ type: 'changed' })).toEqual({ schemaVersion: 1, data: { type: 'changed' } });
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
    expect(notificationDetailsCodec.decodeJson(notificationDetailsCodec.encodeJson(illustratedDetails)).data.polls[0]?.options[1]?.images?.[0]?.alt).toBe('');

    const option = content.polls[0].options[0];
    const withImages = (images: unknown) => ({ schemaVersion: 1, data: { ...command, polls: [{ ...content.polls[0], options: [{ ...option, images }, content.polls[0].options[1]] }] } });
    for (const src of ['http://media.example.com/hotlink.png', '//media.example.com/scheme-relative.png', 'javascript:alert(1)', 'data:image/png;base64,AA==', 'https://media.example.com/a b.png', 'relative/path.png']) {
      expect(createNotificationCommandCodec.safeDecode(withImages([{ src }])).success).toBe(false);
    }
    expect(createNotificationCommandCodec.safeDecode(withImages(Array.from({ length: 9 }, (_, index) => ({ src: `https://media.example.com/${index}.png` })))).success).toBe(false);
    expect(createNotificationCommandCodec.safeDecode(withImages([{ src: 'https://media.example.com/same.png' }, { src: 'https://media.example.com/same.png' }])).success).toBe(false);
    expect(createNotificationCommandCodec.safeDecode(withImages([{ src: 'https://media.example.com/ok.png', alt: 'x'.repeat(201) }])).success).toBe(false);
  });
});
