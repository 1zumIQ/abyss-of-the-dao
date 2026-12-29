import { describe, expect, it, vi } from 'vitest';
import {
  NOTIFICATION_LIMITS,
  notificationSendRequestCodec,
  notificationSendResultCodec,
  sendNotificationCommandCodec,
} from '@daoyuan/notifications/contracts';
import { runPromise } from '@daoyuan/effect-kit/run';
import { enabledWorkshopEnvironment, jsonMutationRequest } from '@/app/workshop/api/_lib/__tests__/handler-http';
import { parseWorkshopJson } from '@/app/workshop/api/_lib/http';
import { createWorkshopNotificationAdministrationHandlers } from './handlers';

const id = '8ca6f7fc-fae0-4469-baf8-59b8fe076d60';

function setup() {
  const send = vi.fn(async (raw: unknown) => {
    const { batchId, sender: _sender, audience, ...content } = notificationSendRequestCodec.decode(raw).data;
    const first = { ...content, id: batchId, audience: audience.type === 'global' ? 'global' as const : 'personal' as const, publishedAt: 1, contentRevision: 1 };
    return notificationSendResultCodec.encode({ batchId, count: 1, first });
  });
  const handlers = createWorkshopNotificationAdministrationHandlers({
    environment: enabledWorkshopEnvironment,
    requireAccess: async () => 'pub_v1_baize',
    parseJson: (request, schema, options) => runPromise(parseWorkshopJson(request, schema, options)),
    readSender: async () => ({ key: 'administrator:pub_v1_baize', kind: 'administrator', name: '白泽', username: 'baize' }),
    people: { byDiscordIds: vi.fn(), search: vi.fn(), roleMembers: vi.fn() },
    backend: { announcements: vi.fn(), send, edit: vi.fn(), get: vi.fn(), messages: vi.fn(), remove: vi.fn(), retract: vi.fn(), senders: vi.fn(), pauseSender: vi.fn() },
  });
  return { handlers, send };
}

function request(body: string) {
  return jsonMutationRequest('/workshop/api/admin/notifications/sends', body);
}

describe('notification-specific bounded request body', () => {
  it('accepts a maximum-length CJK body within the authored schema', async () => {
    const { handlers, send } = setup();
    const body = '通知'.repeat(NOTIFICATION_LIMITS.body / 2);
    const command = sendNotificationCommandCodec.encode({ batchId: id, title: 'Site update', body, polls: [], closesAt: null, audience: { type: 'global' } });
    const response = await handlers.send(request(JSON.stringify(command)));
    expect(response.status).toBe(200);
    expect(send).toHaveBeenCalledOnce();
    expect(notificationSendResultCodec.decode(await response.json()).data.first.body).toBe(body);
  });
});
