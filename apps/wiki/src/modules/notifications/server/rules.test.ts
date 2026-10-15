// @vitest-environment node

import { describe, expect, it } from 'vitest';
import type { NotificationContent, NotificationPoll } from '@daoyuan/notifications/contracts';
import {
  notificationDiscoveryMetadataCodec,
  storedNotificationBallotCodec,
  notificationOwnerCodec,
  type StoredNotification,
  type StoredNotificationBallot,
} from './contracts';
import {
  assertDisplayedNotificationStage,
  assertInitialNotificationDeadline,
  assertNotificationEdit,
  compareNotificationReminders,
  createNotificationDetails,
  createNotificationDiscoveryMetadata,
  createNotificationSummary,
  getNotificationStage,
  isSameNotificationContent,
  validateNotificationVote,
} from './rules';

const id = 'f977b1b4-5efe-4ba4-bf23-6685e13d35a0';
const poll: NotificationPoll = {
  id: '843284cd-3b5a-4454-9d23-56638c8b05c1', question: 'Which theme?', type: 'multiple',
  options: [
    { id: '5c177a1f-d03d-4398-860c-923803fcb4de', label: 'Moon' },
    { id: '2d99a8dd-6b77-4d6c-8ddf-8e3e0646ba25', label: 'Sun' },
    { id: '247847c9-8b94-4015-bae7-d956022c7b21', label: 'Stars' },
  ],
};
const [moon, sun, stars] = poll.options.map((option) => option.id);
const content: NotificationContent = { title: 'Themes', body: 'Vote here', polls: [poll], closesAt: 2_000 };
const notice: StoredNotification = { ...content, id, audience: { type: 'personal', recipientAccountKey: 'viewer' }, publishedAt: 1_000, contentRevision: 2 };

function ballot(accountKey: string, selectedOptionIds: string[]): StoredNotificationBallot {
  return { accountKey, pollId: poll.id, selectedOptionIds };
}

function selectOptions(selectedOptionIds: string[], type: NotificationPoll['type'] = 'multiple') {
  return validateNotificationVote({ ...notice, polls: [{ ...poll, type }] }, {
    pollId: poll.id, selectedOptionIds, contentRevision: notice.contentRevision,
  }, 1_500);
}

describe('voting and ranking', () => {
  it('accepts one to all multiple choices and canonicalizes their order', () => {
    expect(selectOptions([stars, moon, sun])).toEqual([moon, sun, stars]);
    expect(selectOptions([sun])).toEqual([sun]);
    expect(() => selectOptions(['dcdd1f96-65d1-4eea-845e-a9a6a071269e'])).toThrow('INVALID_SELECTION');
    expect(() => selectOptions([moon, sun], 'single')).toThrow('INVALID_SELECTION');
  });

  it('counts a current ballot once per option and gives competition ranks, preserving tie order', () => {
    const result = createNotificationDetails(notice, [ballot('first', [moon, sun]), ballot('second', [sun]), ballot('third', [stars, moon])], 'viewer', 1, 1_500).polls[0].options;
    expect(result.map((option) => ({ id: option.id, votes: option.votes, rank: option.rank }))).toEqual([
      { id: moon, votes: 2, rank: 1 }, { id: sun, votes: 2, rank: 1 }, { id: stars, votes: 1, rank: 3 },
    ]);
    expect(createNotificationDetails(notice, [], 'viewer', 1, 1_500).polls[0].options.map((option) => [option.votes, option.rank])).toEqual([[0, 1], [0, 1], [0, 1]]);
  });

  it('checks the content revision, exact deadline and known poll before accepting choices', () => {
    const command = { pollId: poll.id, selectedOptionIds: [moon], contentRevision: 2 };
    expect(validateNotificationVote(notice, command, 1_999)).toEqual([moon]);
    expect(() => validateNotificationVote(notice, command, 2_000)).toThrow('POLL_CLOSED');
    expect(() => validateNotificationVote(notice, { ...command, contentRevision: 1 }, 1_999)).toThrow('CONTENT_REVISION_CONFLICT');
    expect(() => validateNotificationVote(notice, { ...command, pollId: 'dcdd1f96-65d1-4eea-845e-a9a6a071269e' }, 1_999)).toThrow('INVALID_SELECTION');
  });

  it('projects other users only as aggregate counts and computes participation from current own ballots', () => {
    const secondPoll = { ...poll, id: '6839b3af-e3c3-42e4-b50b-9f9ef8030713' };
    const result = createNotificationDetails({ ...notice, polls: [poll, secondPoll] }, [
      ballot('viewer', [sun]), ballot('other', [moon, sun]),
      { ...ballot('other', [moon]), pollId: secondPoll.id },
    ], 'viewer', 1, 1_500);
    expect(result.polls[0].selectedOptionIds).toEqual([sun]);
    expect(result.polls[0].voterCount).toBe(2);
    expect(result.polls[0].options.find((option) => option.id === sun)?.votes).toBe(2);
    expect(result.participatedPolls).toBe(1);
    expect(result.polls[1].voterCount).toBe(1);
    expect(result.polls[1].selectedOptionIds).toEqual([]);
    expect(result.unread).toBe(false);
    expect(JSON.stringify(result)).not.toContain('recipientAccountKey');
    expect(JSON.stringify(result)).not.toContain('other');
    const replacement = createNotificationDetails(notice, [ballot('viewer', [moon]), ballot('other', [moon, sun])], 'viewer', 1, 1_500);
    expect(replacement.polls[0].voterCount).toBe(2);
    expect(replacement.polls[0].options.find((option) => option.id === sun)?.votes).toBe(1);
  });

  it('keeps option illustrations attached to their option through ranking', () => {
    const illustrated: NotificationPoll = {
      ...poll,
      options: poll.options.map((option, index) => ({
        ...option,
        images: [{ src: `https://media.example.com/notifications/${index}.png`, alt: '' }],
      })),
    };
    const result = createNotificationDetails({ ...notice, polls: [illustrated] }, [ballot('first', [sun]), ballot('second', [sun])], 'viewer', 1, 1_500);
    expect(result.polls[0].options.map((option) => [option.id, option.images?.[0]?.src])).toEqual([
      [sun, 'https://media.example.com/notifications/1.png'],
      [moon, 'https://media.example.com/notifications/0.png'],
      [stars, 'https://media.example.com/notifications/2.png'],
    ]);
  });
});

describe('read stages and reminder ordering', () => {
  it('keeps ordinary notices at stage 1 and closes polls at the cutoff even without an alarm', () => {
    expect(getNotificationStage({ closesAt: null }, 9_000)).toBe(1);
    expect(getNotificationStage(content, 1_999)).toBe(1);
    expect(getNotificationStage(content, 2_000)).toBe(2);
    const metadata = createNotificationDiscoveryMetadata(notice);
    expect(createNotificationSummary(metadata, 1, 1, 2_000)).toMatchObject({ currentStage: 2, unread: true });
    expect(createNotificationSummary(metadata, 0, 0, 9_000).unread).toBe(true);
    expect(createNotificationSummary(metadata, 2, 1, 9_000).unread).toBe(false);
  });

  it('allows displayed invitation/results stages and rejects a future reminder', () => {
    expect(() => assertDisplayedNotificationStage(1, 2)).not.toThrow();
    expect(() => assertDisplayedNotificationStage(2, 2)).not.toThrow();
    expect(() => assertDisplayedNotificationStage(2, 1)).toThrow('INVALID_READ_STAGE');
  });

  it('orders by reminder time and uses stable identity for tied times', () => {
    const rows = [
      { id: 'b', publishedAt: 2_000, closesAt: null },
      { id: 'a', publishedAt: 2_000, closesAt: null },
      { id: 'A', publishedAt: 2_000, closesAt: null },
      { id: 'c', publishedAt: 3_000, closesAt: null },
    ];
    const reads = new Map<string, 1 | 2>();
    expect(rows.sort((left, right) => compareNotificationReminders(left, right, 10_000, reads)).map((row) => row.id)).toEqual(['c', 'A', 'a', 'b']);
  });

  it('orders open polls, other unread, then read, using reminder time within each tier', () => {
    const now = 10_000;
    const rows = [
      { id: 'closed', publishedAt: 1_500, closesAt: now - 2_000 },
      { id: 'notice', publishedAt: now - 500, closesAt: null },
      { id: 'result', publishedAt: 2_000, closesAt: now - 1_000 },
      { id: 'older-vote', publishedAt: 1_000, closesAt: now + 60_000 },
      { id: 'newer-vote', publishedAt: 3_000, closesAt: now + 30_000 },
      { id: 'cutoff', publishedAt: 500, closesAt: now },
    ];
    const reads = new Map<string, 1 | 2>([['older-vote', 1], ['notice', 1], ['result', 1], ['closed', 2]]);
    expect(rows.sort((left, right) => compareNotificationReminders(left, right, now, reads)).map((row) => row.id))
      .toEqual(['newer-vote', 'older-vote', 'cutoff', 'result', 'notice', 'closed']);
  });
});

describe('published edits', () => {
  it('allows wording corrections while retaining ballot structure, including after closure', () => {
    const wording = { ...content, title: 'Updated themes', polls: [{ ...poll, question: 'Pick a theme', options: poll.options.map((option) => ({ ...option, label: `${option.label}!` })) }] };
    expect(() => assertNotificationEdit(content, wording, 2_001)).not.toThrow();
    const reillustrated = { ...content, polls: [{ ...poll, options: poll.options.map((option, index) => ({ ...option, images: [{ src: `https://media.example.com/notifications/${index}-v2.png`, alt: '' }] })) }] };
    expect(() => assertNotificationEdit(content, reillustrated, 1_500)).not.toThrow();
    expect(isSameNotificationContent(notice, reillustrated)).toBe(false);
    expect(isSameNotificationContent(notice, { ...content })).toBe(true);
    expect(isSameNotificationContent(notice, wording)).toBe(false);
    expect(() => assertNotificationEdit(content, { ...content, polls: [{ ...poll, type: 'single' }] }, 1_500)).toThrow('INVALID_POLL_STRUCTURE');
    expect(() => assertNotificationEdit(content, { ...content, polls: [{ ...poll, options: [...poll.options].reverse() }] }, 1_500)).toThrow('INVALID_POLL_STRUCTURE');
    expect(() => assertNotificationEdit(content, { ...content, polls: [] }, 1_500)).toThrow('INVALID_POLL_STRUCTURE');
  });

  it('allows only a future cutoff edit while the latest cutoff is active', () => {
    expect(() => assertNotificationEdit(content, { ...content, closesAt: 3_000 }, 1_500)).not.toThrow();
    expect(() => assertNotificationEdit(content, { ...content, closesAt: 1_500 }, 1_500)).toThrow('DEADLINE_CHANGE_NOT_ALLOWED');
    expect(() => assertNotificationEdit(content, { ...content, closesAt: 3_000 }, 2_000)).toThrow('DEADLINE_CHANGE_NOT_ALLOWED');
    expect(() => assertNotificationEdit(content, { ...content, closesAt: null }, 1_500)).toThrow('DEADLINE_CHANGE_NOT_ALLOWED');
    expect(() => assertInitialNotificationDeadline(content, 2_000)).toThrow('DEADLINE_CHANGE_NOT_ALLOWED');
    expect(() => assertInitialNotificationDeadline({ ...content, polls: [], closesAt: null }, 2_000)).not.toThrow();
  });
});

const metadata = createNotificationDiscoveryMetadata(notice);
const privateBoundaries = [
  ['stored notification owner', notificationOwnerCodec, { initialFingerprint: 'a'.repeat(64), notification: notice }],
  ['discovery metadata', notificationDiscoveryMetadataCodec, metadata],
  ['stored ballot', storedNotificationBallotCodec, ballot('viewer', [moon])],
] as const;

describe('Wiki notification persistence and Actor RPC codecs', () => {
  it.each(privateBoundaries)('reads the initial %s Envelope', (_name, codec, value) => {
    const encoded = { schemaVersion: 1, data: value };
    expect(codec.decode(encoded).data).toEqual(value);
  });
});
