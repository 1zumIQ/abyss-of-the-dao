import 'server-only';

import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';
import {
  compareNotificationReminderFacts,
  type NotificationContent,
  type NotificationDetails,
  type NotificationErrorCode,
  type NotificationPoll,
  type NotificationPollDetails,
  type NotificationRankedOption,
  type NotificationReadStage,
  type NotificationReminderFacts,
  type NotificationSummary,
  type VoteNotificationCommand,
} from '@daoyuan/notifications/contracts';
import type {
  NotificationDiscoveryMetadata,
  NotificationLastReadStage,
  StoredNotification,
  StoredNotificationBallot,
} from '@/modules/notifications/server/contracts';

export class NotificationDomainError extends Error {
  constructor(readonly code: NotificationErrorCode, options?: ErrorOptions) {
    super(code, options);
    this.name = 'NotificationDomainError';
  }
}

/** Only caller input is an expected rejection; storage and RPC decoding failures must escape. */
export function decodeNotificationRequest<Result>(codec: Readonly<{ decode(input: unknown): Result }>, input: unknown): Result {
  try {
    return codec.decode(input);
  } catch (error) {
    if (error instanceof z.ZodError) throw new NotificationDomainError('INVALID_REQUEST', { cause: error });
    throw error;
  }
}

export function getNotificationStage(
  notification: Pick<NotificationContent, 'closesAt'>,
  now: number,
): NotificationReadStage {
  return notification.closesAt !== null && now >= notification.closesAt ? 2 : 1;
}

/** Rejects acknowledgement of a reminder that has not been displayed yet. */
export function assertDisplayedNotificationStage(
  displayedStage: NotificationReadStage,
  currentStage: NotificationReadStage,
): void {
  if (displayedStage > currentStage) throw new NotificationDomainError('INVALID_READ_STAGE');
}

/** Produces a stable set in published option order for insertion or replacement. */
function normalizeVoteSelection(poll: NotificationPoll, selectedOptionIds: readonly string[]): string[] {
  if (poll.type === 'single' && selectedOptionIds.length !== 1) {
    throw new NotificationDomainError('INVALID_SELECTION');
  }
  const selected = new Set(selectedOptionIds);
  if (selectedOptionIds.some((id) => !poll.options.some((option) => option.id === id))) {
    throw new NotificationDomainError('INVALID_SELECTION');
  }
  return poll.options.filter((option) => selected.has(option.id)).map((option) => option.id);
}

export function assertInitialNotificationDeadline(content: NotificationContent, now: number): void {
  if (content.closesAt !== null && content.closesAt <= now) {
    throw new NotificationDomainError('DEADLINE_CHANGE_NOT_ALLOWED');
  }
}

/** Returns normalized selections only after the latest revision and cutoff checks. */
export function validateNotificationVote(
  notification: StoredNotification,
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
  return normalizeVoteSelection(poll, command.selectedOptionIds);
}

export function getEditableNotificationContent(content: NotificationContent): NotificationContent {
  return { title: content.title, body: content.body, polls: content.polls, closesAt: content.closesAt };
}

export function isSameNotificationContent(left: NotificationContent, right: NotificationContent): boolean {
  return canonicalizeJson(getEditableNotificationContent(left)) === canonicalizeJson(getEditableNotificationContent(right));
}

/** Wording may change; existing ballot identities, order and mode may not. */
export function assertNotificationEdit(
  current: NotificationContent,
  desired: NotificationContent,
  now: number,
): void {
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

/** Current ballots contribute one count per selected option, with competition ranks. */
function rankPollOptions(
  poll: NotificationPoll,
  selections: readonly (readonly string[])[],
): NotificationRankedOption[] {
  const counts = new Map(poll.options.map((option) => [option.id, 0]));
  for (const selection of selections) {
    for (const id of selection) {
      const count = counts.get(id);
      if (count === undefined) throw new NotificationDomainError('INVALID_SELECTION');
      counts.set(id, count + 1);
    }
  }
  const ranked = poll.options.map((option, publishedOrder) => ({
    ...option,
    votes: counts.get(option.id)!,
    publishedOrder,
  })).sort((left, right) => right.votes - left.votes || left.publishedOrder - right.publishedOrder);
  let rank = 1;
  return ranked.map((option, index) => {
    if (index > 0 && option.votes !== ranked[index - 1].votes) rank = index + 1;
    return { id: option.id, label: option.label, images: option.images, votes: option.votes, rank };
  });
}

export function createNotificationDiscoveryMetadata(notification: StoredNotification): NotificationDiscoveryMetadata {
  return {
    id: notification.id,
    title: notification.title,
    audience: notification.audience.type,
    publishedAt: notification.publishedAt,
    closesAt: notification.closesAt,
    pollCount: notification.polls.length,
    contentRevision: notification.contentRevision,
  };
}

export function createNotificationSummary(
  metadata: NotificationDiscoveryMetadata,
  lastReadStage: NotificationLastReadStage,
  participatedPolls: number,
  now: number,
): NotificationSummary {
  const currentStage = getNotificationStage(metadata, now);
  return {
    id: metadata.id,
    title: metadata.title,
    audience: metadata.audience,
    pollCount: metadata.pollCount,
    currentStage,
    unread: lastReadStage < currentStage,
    participatedPolls,
    publishedAt: metadata.publishedAt,
    closesAt: metadata.closesAt,
  };
}

/** The projection exposes only aggregates and this account's ballot. */
export function createNotificationDetails(
  notification: StoredNotification,
  ballots: readonly StoredNotificationBallot[],
  accountKey: string,
  lastReadStage: NotificationLastReadStage,
  now: number,
): NotificationDetails {
  const ballotsByPoll = new Map<string, StoredNotificationBallot[]>();
  for (const ballot of ballots) {
    const group = ballotsByPoll.get(ballot.pollId);
    if (group) group.push(ballot);
    else ballotsByPoll.set(ballot.pollId, [ballot]);
  }
  const polls: NotificationPollDetails[] = notification.polls.map((poll) => {
    const pollBallots = ballotsByPoll.get(poll.id) ?? [];
    const own = pollBallots.find((ballot) => ballot.accountKey === accountKey);
    return {
      ...poll,
      options: rankPollOptions(poll, pollBallots.map((ballot) => ballot.selectedOptionIds)),
      selectedOptionIds: own?.selectedOptionIds ?? [],
      voterCount: pollBallots.length,
    };
  });
  const currentStage = getNotificationStage(notification, now);
  return {
    ...getEditableNotificationContent(notification),
    id: notification.id,
    polls,
    contentRevision: notification.contentRevision,
    audience: notification.audience.type,
    currentStage,
    unread: lastReadStage < currentStage,
    participatedPolls: polls.filter((poll) => poll.selectedOptionIds.length > 0).length,
  };
}

type ReminderMetadata = Pick<NotificationDiscoveryMetadata, 'id' | 'publishedAt' | 'closesAt'>;

/** Orders discovery metadata by the shared reminder order for one reader's read stages. */
export function compareNotificationReminders(
  left: ReminderMetadata,
  right: ReminderMetadata,
  now: number,
  readStages: ReadonlyMap<string, NotificationLastReadStage>,
): number {
  const facts = (metadata: ReminderMetadata): NotificationReminderFacts => {
    const stage = getNotificationStage(metadata, now);
    return {
      id: metadata.id,
      // Validated notification content gives a deadline only to voting notices.
      voting: metadata.closesAt !== null,
      stage,
      unread: (readStages.get(metadata.id) ?? 0) < stage,
      publishedAt: metadata.publishedAt,
      closesAt: metadata.closesAt,
    };
  };
  return compareNotificationReminderFacts(facts(left), facts(right));
}
