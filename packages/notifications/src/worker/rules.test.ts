import { describe, expect, it } from 'vitest';
import type { NotificationContent, NotificationPoll } from '@daoyuan/notifications/contracts';

import {
  NotificationDomainError,
  assertInitialNotificationDeadline,
  assertNotificationEdit,
  isSameNotificationContent,
  rankPollOptions,
  validateNotificationVote,
} from './rules';

const poll: NotificationPoll = {
  id: '843284cd-3b5a-4454-9d23-56638c8b05c1',
  question: 'Which theme?',
  type: 'multiple',
  options: [
    { id: '5c177a1f-d03d-4398-860c-923803fcb4de', label: 'Moon' },
    { id: '2d99a8dd-6b77-4d6c-8ddf-8e3e0646ba25', label: 'Sun' },
    { id: '247847c9-8b94-4015-bae7-d956022c7b21', label: 'Stars' },
  ],
};
const [moon, sun, stars] = poll.options.map((option) => option.id) as [string, string, string];
const content: NotificationContent = { title: 'Themes', body: 'Vote here', polls: [poll], closesAt: 2_000 };
const notice = { contentRevision: 2, closesAt: 2_000, polls: [poll] };
const vote = (selectedOptionIds: string[], fields: object = {}) => ({ pollId: poll.id, selectedOptionIds, contentRevision: 2, ...fields });

function rejection(run: () => unknown): string | undefined {
  try {
    run();
  } catch (error) {
    if (error instanceof NotificationDomainError) return error.code;
    throw error;
  }
  return undefined;
}

describe('voting and ranking', () => {
  it('accepts one to all multiple choices and returns them in published order', () => {
    expect(validateNotificationVote(notice, vote([stars, moon]), 1_000)).toEqual([moon, stars]);
    expect(validateNotificationVote(notice, vote([sun]), 1_000)).toEqual([sun]);
  });

  it('requires exactly one choice for a single-choice poll', () => {
    const single = { ...notice, polls: [{ ...poll, type: 'single' as const }] };
    expect(validateNotificationVote(single, vote([sun]), 1_000)).toEqual([sun]);
    expect(rejection(() => validateNotificationVote(single, vote([sun, moon]), 1_000))).toBe('INVALID_SELECTION');
  });

  it('checks the content revision, the exact deadline and a known poll and option', () => {
    expect(rejection(() => validateNotificationVote(notice, vote([sun], { contentRevision: 1 }), 1_000))).toBe('CONTENT_REVISION_CONFLICT');
    expect(rejection(() => validateNotificationVote(notice, vote([sun]), 2_000))).toBe('POLL_CLOSED');
    expect(rejection(() => validateNotificationVote({ ...notice, closesAt: null }, vote([sun]), 1_000))).toBe('POLL_CLOSED');
    expect(rejection(() => validateNotificationVote(notice, vote([sun], { pollId: moon }), 1_000))).toBe('INVALID_SELECTION');
    expect(rejection(() => validateNotificationVote(notice, vote([poll.id]), 1_000))).toBe('INVALID_SELECTION');
  });

  it('gives competition ranks and keeps published order within a tie', () => {
    const ranked = rankPollOptions(poll, new Map([[sun, 2], [stars, 2], [moon, 1]]));
    expect(ranked.map((option) => [option.id, option.votes, option.rank])).toEqual([[sun, 2, 1], [stars, 2, 1], [moon, 1, 3]]);
  });

  it('shows every option with zero votes and keeps illustrations attached through ranking', () => {
    const images = [{ src: 'https://media.example.com/stars.png', alt: '' }];
    const illustrated = { ...poll, options: poll.options.map((option) => option.id === stars ? { ...option, images } : option) };
    const ranked = rankPollOptions(illustrated, new Map([[stars, 1]]));
    expect(ranked[0]).toMatchObject({ id: stars, rank: 1, images });
    expect(ranked.slice(1).map((option) => [option.votes, option.rank])).toEqual([[0, 2], [0, 2]]);
  });
});

describe('published edits', () => {
  it('allows wording corrections, including after closure', () => {
    const reworded = { ...content, title: 'Better', polls: [{ ...poll, question: 'Better?', options: poll.options.map((option) => ({ ...option, label: `${option.label}!` })) }] };
    expect(rejection(() => assertNotificationEdit(content, reworded, 9_000))).toBeUndefined();
    expect(isSameNotificationContent(content, reworded)).toBe(false);
    expect(isSameNotificationContent(content, { ...content, polls: [{ ...poll }] })).toBe(true);
  });

  it('refuses a change to ballot identities, order or voting mode', () => {
    const reversed = { ...poll, options: [...poll.options].reverse() };
    for (const polls of [[], [reversed], [{ ...poll, type: 'single' as const }], [{ ...poll, options: poll.options.slice(0, 2) }]]) {
      expect(rejection(() => assertNotificationEdit(content, { ...content, polls }, 1_000))).toBe('INVALID_POLL_STRUCTURE');
    }
  });

  it('allows only a future cutoff while the current cutoff is still active', () => {
    expect(rejection(() => assertNotificationEdit(content, { ...content, closesAt: 3_000 }, 1_000))).toBeUndefined();
    expect(rejection(() => assertNotificationEdit(content, { ...content, closesAt: 500 }, 1_000))).toBe('DEADLINE_CHANGE_NOT_ALLOWED');
    expect(rejection(() => assertNotificationEdit(content, { ...content, closesAt: 3_000 }, 2_000))).toBe('DEADLINE_CHANGE_NOT_ALLOWED');
    // An unchanged past deadline does not block a wording edit.
    expect(rejection(() => assertNotificationEdit(content, { ...content, title: 'New' }, 9_000))).toBeUndefined();
  });

  it('requires a future deadline when a poll is first published', () => {
    expect(rejection(() => assertInitialNotificationDeadline({ closesAt: 1_000 }, 1_000))).toBe('DEADLINE_CHANGE_NOT_ALLOWED');
    expect(rejection(() => assertInitialNotificationDeadline({ closesAt: 1_001 }, 1_000))).toBeUndefined();
    expect(rejection(() => assertInitialNotificationDeadline({ closesAt: null }, 1_000))).toBeUndefined();
  });
});
