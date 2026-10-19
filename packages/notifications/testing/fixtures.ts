import { notificationChangedSignalCodec, type NotificationDetails, type NotificationList, type NotificationOptionImage } from '@daoyuan/notifications/contracts';

export const notificationId = '11111111-1111-4111-8111-111111111111';
export const notificationPollId = '22222222-2222-4222-8222-222222222222';
export const firstNotificationOptionId = '33333333-3333-4333-8333-333333333333';
export const secondNotificationOptionId = '44444444-4444-4444-8444-444444444444';

const themeVoteOptionIds = [
  '66666666-6666-4666-8666-666666666661',
  '66666666-6666-4666-8666-666666666662',
  '66666666-6666-4666-8666-666666666663',
  '66666666-6666-4666-8666-666666666664',
] as const;
/** Theme 1..4 carry 3, 2, 4 and 5 example/schematic images. */
export const themeVoteImageCounts = [3, 2, 4, 5] as const;

function notificationOptionImagesFixture(theme: number, count: number): NotificationOptionImage[] {
  return Array.from({ length: count }, (_, index) => ({
    src: `https://media.example.com/notifications/theme-${theme}/schematic-${index + 1}.png`,
    alt: '',
  }));
}

/** A site-wide illustration-theme vote; options are listed in ranked order as the API returns them. */
export function themeVoteNotificationFixture(overrides: Partial<NotificationDetails> = {}): NotificationDetails {
  return notificationDetailsFixture({
    title: 'Next illustration theme',
    body: 'Review each theme’s example images and schematic, then vote for the next illustration theme.',
    polls: [{
      id: notificationPollId, question: 'Choose the next illustration theme', type: 'single',
      selectedOptionIds: [], voterCount: 22,
      options: [
        { id: themeVoteOptionIds[0], label: 'Theme 1', images: notificationOptionImagesFixture(1, themeVoteImageCounts[0]), votes: 7, rank: 1 },
        { id: themeVoteOptionIds[2], label: 'Theme 3', images: notificationOptionImagesFixture(3, themeVoteImageCounts[2]), votes: 7, rank: 1 },
        { id: themeVoteOptionIds[3], label: 'Theme 4', images: notificationOptionImagesFixture(4, themeVoteImageCounts[3]), votes: 5, rank: 3 },
        { id: themeVoteOptionIds[1], label: 'Theme 2', images: notificationOptionImagesFixture(2, themeVoteImageCounts[1]), votes: 3, rank: 4 },
      ],
    }],
    ...overrides,
  });
}

export class TestNotificationSocket {
  static connections: TestNotificationSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  closed = false;

  constructor(readonly url: URL) { TestNotificationSocket.connections.push(this); }
  open() { this.onopen?.(); }
  signal() { this.onmessage?.(new MessageEvent('message', { data: notificationChangedSignalCodec.encodeJson({ type: 'changed' }) })); }
  close() { this.closed = true; this.onclose?.(new CloseEvent('close', { code: 1000 })); }
}

export function notificationDetailsFixture(overrides: Partial<NotificationDetails> = {}): NotificationDetails {
  return {
    id: notificationId, title: 'Weekly vote', body: 'Choose the next theme.', audience: 'global',
    contentRevision: 1, currentStage: 1, unread: true, participatedPolls: 0,
    closesAt: Date.now() + 3_600_000,
    polls: [{
      id: notificationPollId, question: 'Choose a theme', type: 'single',
      selectedOptionIds: [], voterCount: 2,
      options: [{ id: firstNotificationOptionId, label: 'Forest', votes: 1, rank: 1 },
        { id: secondNotificationOptionId, label: 'Ocean', votes: 1, rank: 1 }],
    }],
    ...overrides,
  };
}

export function notificationListFixture(
  item = notificationDetailsFixture(),
  page = 0,
  hasMore = false,
): NotificationList {
  return {
    page, hasMore,
    items: [{
      id: item.id, title: item.title, audience: item.audience, currentStage: item.currentStage,
      unread: item.unread, pollCount: item.polls.length, participatedPolls: item.participatedPolls,
      publishedAt: Date.now() - 3_600_000,
      closesAt: item.closesAt,
    }],
  };
}

export function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}
