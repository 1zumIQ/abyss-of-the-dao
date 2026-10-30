import 'server-only';

import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import type {
  NotificationContent,
  NotificationErrorCode,
  NotificationPoll,
  NotificationRankedOption,
  VoteNotificationCommand,
} from '@daoyuan/notifications/contracts';

export class NotificationDomainError extends Error {
  constructor(readonly code: NotificationErrorCode, options?: ErrorOptions) {
    super(code, options);
    this.name = 'NotificationDomainError';
  }
}

export function assertInitialNotificationDeadline(content: Pick<NotificationContent, 'closesAt'>, now: number): void {
  if (content.closesAt !== null && content.closesAt <= now) {
    throw new NotificationDomainError('DEADLINE_CHANGE_NOT_ALLOWED');
  }
}

/** Returns selections in published option order, after the revision and cutoff checks. */
export function validateNotificationVote(
  notification: Readonly<{ contentRevision: number; closesAt: number | null; polls: readonly NotificationPoll[] }>,
  command: VoteNotificationCommand,
  now: number,
): string[] {
  if (command.contentRevision !== notification.contentRevision) {
    throw new NotificationDomainError('CONTENT_REVISION_CONFLICT');
  }
  if (notification.closesAt === null || now >= notification.closesAt) {
    throw new NotificationDomainError('POLL_CLOSED');
  }
  const poll = notification.polls.find((candidate) => candidate.id === command.pollId);
  if (!poll) throw new NotificationDomainError('INVALID_SELECTION');
  if (poll.type === 'single' && command.selectedOptionIds.length !== 1) {
    throw new NotificationDomainError('INVALID_SELECTION');
  }
  if (command.selectedOptionIds.some((id) => !poll.options.some((option) => option.id === id))) {
    throw new NotificationDomainError('INVALID_SELECTION');
  }
  const selected = new Set(command.selectedOptionIds);
  return poll.options.filter((option) => selected.has(option.id)).map((option) => option.id);
}

export function isSameNotificationContent(left: NotificationContent, right: NotificationContent): boolean {
  const editable = ({ title, body, polls, closesAt }: NotificationContent) => canonicalizeJson({ title, body, polls, closesAt });
  return editable(left) === editable(right);
}

/** Wording may change; existing ballot identities, order and mode may not. */
export function assertNotificationEdit(current: NotificationContent, desired: NotificationContent, now: number): void {
  if (
    current.polls.length !== desired.polls.length
    || current.polls.some((poll, index) => {
      const next = desired.polls[index];
      return !next
        || poll.id !== next.id
        || poll.type !== next.type
        || poll.options.length !== next.options.length
        || poll.options.some((option, optionIndex) => option.id !== next.options[optionIndex]?.id);
    })
  ) {
    throw new NotificationDomainError('INVALID_POLL_STRUCTURE');
  }
  if (
    current.closesAt !== desired.closesAt
    && (current.closesAt === null || current.closesAt <= now || desired.closesAt === null || desired.closesAt <= now)
  ) {
    throw new NotificationDomainError('DEADLINE_CHANGE_NOT_ALLOWED');
  }
}

/** Sorts by votes then published order, with competition ranks such as 1, 1, 3. */
export function rankPollOptions(
  poll: NotificationPoll,
  votes: ReadonlyMap<string, number>,
): NotificationRankedOption[] {
  const ranked = poll.options
    .map((option, publishedOrder) => ({ option, votes: votes.get(option.id) ?? 0, publishedOrder }))
    .sort((left, right) => right.votes - left.votes || left.publishedOrder - right.publishedOrder);
  let rank = 1;
  return ranked.map((entry, index) => {
    if (index > 0 && entry.votes !== ranked[index - 1].votes) rank = index + 1;
    return { ...entry.option, votes: entry.votes, rank };
  });
}
