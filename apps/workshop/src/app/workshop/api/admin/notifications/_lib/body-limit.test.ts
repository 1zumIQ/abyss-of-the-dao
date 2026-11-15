import { describe, expect, it, vi } from 'vitest';
import {
  adminNotificationCodec,
  createNotificationCommandCodec,
  NOTIFICATION_LIMITS,
} from '@daoyuan/notifications/contracts';
import { parseWorkshopJson } from '@/app/workshop/api/_lib/http';
import { createWorkshopNotificationAdministrationHandlers } from './handlers';

const id = '8ca6f7fc-fae0-4469-baf8-59b8fe076d60';

function setup() {
  const create = vi.fn(async (raw: unknown) => {
    const command = createNotificationCommandCodec.decode(raw).data;
    return adminNotificationCodec.encode({ ...command, id: command.notificationId, audience: command.audience.type, publishedAt: 1, contentRevision: 1 });
  });
  const handlers = createWorkshopNotificationAdministrationHandlers({
    environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
    requireAccess: async () => undefined,
    evaluateMutation: () => ({ ok: true }),
    parseJson: parseWorkshopJson,
    backend: { announcements: vi.fn(), create, edit: vi.fn(), get: vi.fn(), messages: vi.fn(), remove: vi.fn() },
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
