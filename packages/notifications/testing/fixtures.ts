import { notificationChangedSignalCodec, type NotificationDetails, type NotificationList } from '@daoyuan/notifications/contracts';

export const notificationId = '11111111-1111-4111-8111-111111111111';
export const notificationPollId = '22222222-2222-4222-8222-222222222222';
export const firstNotificationOptionId = '33333333-3333-4333-8333-333333333333';
export const secondNotificationOptionId = '44444444-4444-4444-8444-444444444444';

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
    }],
  };
}

export function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}
