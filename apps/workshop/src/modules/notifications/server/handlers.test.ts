import { describe, expect, it, vi } from 'vitest';
import { adminNotificationCodec, createNotificationCommandCodec, deleteNotificationCommandCodec, deleteNotificationResultCodec, notificationErrorCodec } from '@daoyuan/notifications/contracts';
import { WorkshopIdentityError } from '@/modules/identity/domain/contracts';
import { createNotificationAdministrationHandlers } from './handlers';

const id = '8ca6f7fc-fae0-4469-baf8-59b8fe076d60';
const notice = { id, title: 'Site update', body: 'News', polls: [], closesAt: null, audience: 'global' as const, publishedAt: 1, contentRevision: 1 };
const command = createNotificationCommandCodec.encode({ notificationId: id, title: notice.title, body: notice.body, polls: [], closesAt: null, audience: { type: 'global' } });

function setup(overrides: Partial<Parameters<typeof createNotificationAdministrationHandlers>[0]> = {}) {
  const backend = { list: vi.fn(async () => null), get: vi.fn(async () => adminNotificationCodec.encode(notice)), create: vi.fn(async () => adminNotificationCodec.encode(notice)), edit: vi.fn(async () => adminNotificationCodec.encode(notice)), remove: vi.fn(async (): Promise<unknown> => deleteNotificationResultCodec.encode({ id })) };
  const requireAccess = vi.fn(async () => undefined);
  const handlers = createNotificationAdministrationHandlers({ environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' }, requireAccess, evaluateMutation: () => ({ ok: true }), parseJson: async (request, schema) => ({ ok: true, value: schema.parse(await request.json() as unknown) }), backend, ...overrides });
  return { handlers, backend, requireAccess };
}
const createRequest = () => new Request('https://example.com/workshop/api/admin/notifications', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(command) });
const deleteRequest = () => new Request(`https://example.com/workshop/api/admin/notifications/${id}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: deleteNotificationCommandCodec.encodeJson({ expectedContentRevision: 1 }) });

describe('notification administration HTTP boundary', () => {
  it('fails closed when the Workshop delivery is disabled', async () => {
    const { handlers, backend, requireAccess } = setup({ environment: {} });
    expect((await handlers.create(createRequest())).status).toBe(404);
    expect(backend.create).not.toHaveBeenCalled();
    expect(requireAccess).not.toHaveBeenCalled();
  });
  it('checks mutation Origin before authentication or command parsing', async () => {
    const { handlers, backend, requireAccess } = setup({ evaluateMutation: () => ({ ok: false, reason: 'ORIGIN_FORBIDDEN' }) });
    expect((await handlers.create(createRequest())).status).toBe(404);
    expect(backend.create).not.toHaveBeenCalled();
    expect(requireAccess).not.toHaveBeenCalled();
  });
  it('rejects a forbidden administrator before invoking storage', async () => {
    const { handlers, backend } = setup({ requireAccess: async () => { throw new WorkshopIdentityError('FORBIDDEN', 'Denied'); } });
    expect((await handlers.create(createRequest())).status).toBe(403);
    expect(backend.create).not.toHaveBeenCalled();
  });
  it('decodes commands and emits protected no-store responses', async () => {
    const { handlers, backend } = setup();
    const response = await handlers.create(createRequest());
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(adminNotificationCodec.decode(await response.json()).data.title).toBe(notice.title);
    expect(backend.create).toHaveBeenCalledWith(id, command);
  });
  it('returns safe conflict codes and never exposes raw errors or recipient IDs', async () => {
    const { handlers, backend } = setup();
    backend.create.mockImplementationOnce(async () => notificationErrorCodec.encode({ code: 'CREATE_INTENT_CONFLICT' }) as never);
    expect((await handlers.create(createRequest())).status).toBe(409);
    backend.create.mockRejectedValueOnce(new Error('Recipient 123456789012345678 unavailable'));
    const response = await handlers.create(createRequest());
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain('123456789012345678');
  });
  it('deletes one revision and preserves conflict and retryable cleanup errors', async () => {
    const { handlers, backend } = setup();
    const response = await handlers.remove(deleteRequest(), id);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(deleteNotificationResultCodec.decode(await response.json()).data).toEqual({ id });
    expect(backend.remove).toHaveBeenCalledWith(id, deleteNotificationCommandCodec.encode({ expectedContentRevision: 1 }));
    backend.remove.mockResolvedValueOnce(notificationErrorCodec.encode({ code: 'CONTENT_REVISION_CONFLICT' }));
    expect((await handlers.remove(deleteRequest(), id)).status).toBe(409);
    backend.remove.mockResolvedValueOnce(notificationErrorCodec.encode({ code: 'DISCOVERY_UPDATE_FAILED' }));
    expect((await handlers.remove(deleteRequest(), id)).status).toBe(503);
  });
  it('rejects deletion before storage for an unauthorized administrator', async () => {
    const { handlers, backend } = setup({ requireAccess: async () => { throw new WorkshopIdentityError('FORBIDDEN', 'Denied'); } });
    expect((await handlers.remove(deleteRequest(), id)).status).toBe(403);
    expect(backend.remove).not.toHaveBeenCalled();
  });
});
