import { describe, expect, it, vi } from 'vitest';
import {
  adminNotificationCodec,
  createNotificationCommandCodec,
  NOTIFICATION_LIMITS,
  notificationSendRequestCodec,
  notificationSendResultCodec,
} from '@daoyuan/notifications/contracts';
import { runPromise } from '@daoyuan/effect-kit/run';
import { parseWorkshopJson } from '@/app/workshop/api/_lib/http';
import { createWorkshopNotificationAdministrationHandlers } from './handlers';

const id = '8ca6f7fc-fae0-4469-baf8-59b8fe076d60';

function setup() {
  const create = vi.fn(async (raw: unknown) => {
    const { batchId, sender: _sender, audience, ...content } = notificationSendRequestCodec.decode(raw).data;
    const first = { ...content, id: batchId, audience: audience.type === 'global' ? 'global' as const : 'personal' as const, publishedAt: 1, contentRevision: 1 };
    return notificationSendResultCodec.encode({ batchId, count: 1, first });
  });
  const handlers = createWorkshopNotificationAdministrationHandlers({
    environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
    requireAccess: async () => undefined,
    evaluateMutation: () => ({ ok: true }),
    parseJson: (request, schema, options) => runPromise(parseWorkshopJson(request, schema, options)),
    readSender: async () => ({ key: 'administrator:pub_v1_baize', kind: 'administrator', name: '白泽', username: 'baize' }),
    people: { byDiscordIds: vi.fn(), search: vi.fn(), roleMembers: vi.fn() },
    backend: { announcements: vi.fn(), send: create, edit: vi.fn(), get: vi.fn(), messages: vi.fn(), remove: vi.fn(), retract: vi.fn(), senders: vi.fn(), pauseSender: vi.fn() },
  });
  return { handlers, create };
}

function request(body: string) {
  return new Request('https://example.com/workshop/api/admin/notifications', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
}

describe('notification-specific bounded request body', () => {
  it('accepts a maximum-length CJK body within the authored schema', async () => {
    const { handlers, create } = setup();
    const body = '通知'.repeat(NOTIFICATION_LIMITS.body / 2);
    const command = createNotificationCommandCodec.encode({ notificationId: id, title: 'Site update', body, polls: [], closesAt: null, audience: { type: 'global' } });
    const response = await handlers.create(request(JSON.stringify(command)));
    expect(response.status).toBe(200);
    expect(create).toHaveBeenCalledOnce();
    expect(adminNotificationCodec.decode(await response.json()).data.body).toBe(body);
  });
});
