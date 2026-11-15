import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminAnnouncementPageCodec, adminAnnouncementQueryCodec, adminMessageQueryCodec, adminNotificationCodec, createNotificationCommandCodec, deleteNotificationCommandCodec, deleteNotificationResultCodec, notificationErrorCodec } from '@daoyuan/notifications/contracts';
import { createNotificationAdministrationHandlers, type NotificationAdministrationFailureReport } from './handlers';

afterEach(() => {
  vi.restoreAllMocks();
});

/** The delivery's access rejection, classified by its own injected rule. */
class AccessRejection extends Error {
  constructor(readonly code: 'UNAUTHENTICATED' | 'FORBIDDEN') {
    super(code);
  }
}

const id = '8ca6f7fc-fae0-4469-baf8-59b8fe076d60';
const notice = { id, title: 'Site update', body: 'News', polls: [], closesAt: null, audience: 'global' as const, publishedAt: 1, contentRevision: 1 };
const command = createNotificationCommandCodec.encode({ notificationId: id, title: notice.title, body: notice.body, polls: [], closesAt: null, audience: { type: 'global' } });

function setup(overrides: Partial<Parameters<typeof createNotificationAdministrationHandlers>[0]> = {}) {
  const page = adminAnnouncementPageCodec.encode({ items: [], total: 0, next: null, now: 1, tabs: { announcements: 0, personal: 0 } });
  const backend = { announcements: vi.fn(async (): Promise<unknown> => page), messages: vi.fn(async (): Promise<unknown> => null), get: vi.fn(async () => adminNotificationCodec.encode(notice)), create: vi.fn(async () => adminNotificationCodec.encode(notice)), edit: vi.fn(async () => adminNotificationCodec.encode(notice)), remove: vi.fn(async (): Promise<unknown> => deleteNotificationResultCodec.encode({ id })) };
  const requireAccess = vi.fn(async () => undefined);
  const reports: NotificationAdministrationFailureReport[] = [];
  const handlers = createNotificationAdministrationHandlers({
    environment: { DELIVERY_ENABLED: 'true' },
    isEnabled: (environment) => environment.DELIVERY_ENABLED === 'true',
    requireAccess,
    classifyAccessFailure: (error) => error instanceof AccessRejection ? error.code : null,
    evaluateMutation: () => ({ ok: true }),
    parseJson: async (request, schema) => ({ ok: true, value: schema.parse(await request.json() as unknown) }),
    json: (schema, value, init) => Response.json(schema.parse(value), init),
    securityHeaders: { 'X-Content-Type-Options': 'nosniff' },
    readFailureMetadata: (error) => error instanceof Error && 'retryable' in error ? { classification: 'provider_transient', retryable: true } : {},
    reportFailure: (_request, report) => {
      reports.push(report);
      return report.response;
    },
    backend,
    ...overrides,
  });
  return { handlers, backend, requireAccess, reports };
}
const createRequest = () => new Request('https://example.com/workshop/api/admin/notifications', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(command) });
const deleteRequest = () => new Request(`https://example.com/workshop/api/admin/notifications/${id}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: deleteNotificationCommandCodec.encodeJson({ expectedContentRevision: 1 }) });

const listRequest = (query: string) => new Request(`https://example.com/workshop/api/admin/notifications${query}`);

describe('notification administration HTTP boundary', () => {
  it('reads list searches, filters and cursors from the URL and forwards them as versioned queries', async () => {
    const { handlers, backend } = setup();
    expect((await handlers.announcements(listRequest(''))).status).toBe(200);
    expect(backend.announcements).toHaveBeenLastCalledWith(adminAnnouncementQueryCodec.encode({ search: '', polls: 'all', cursor: null }));
    const cursor = { publishedAt: 1_700_000_000_000, id };
    const search = new URLSearchParams({ q: ' 版本 ', polls: 'open', cursor: `${cursor.publishedAt}.${id}` });
    expect((await handlers.announcements(listRequest(`?${search}`))).status).toBe(200);
    expect(backend.announcements).toHaveBeenLastCalledWith(adminAnnouncementQueryCodec.encode({ search: '版本', polls: 'open', cursor }));
    await handlers.messages(listRequest(`/messages?cursor=${cursor.publishedAt}.${id}`));
    expect(backend.messages).toHaveBeenLastCalledWith(adminMessageQueryCodec.encode({ cursor }));
  });
  it.each(['?page=1', '?polls=soon', '?cursor=tomorrow', '?q=a&q=b', `?q=${'x'.repeat(129)}`])('rejects the list query %s before storage', async (query) => {
    const { handlers, backend } = setup();
    expect((await handlers.announcements(listRequest(query))).status).toBe(400);
    expect(backend.announcements).not.toHaveBeenCalled();
  });
  it('fails closed when the delivery is disabled', async () => {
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
    const { handlers, backend } = setup({ requireAccess: async () => { throw new AccessRejection('FORBIDDEN'); } });
    expect((await handlers.create(createRequest())).status).toBe(403);
    expect(backend.create).not.toHaveBeenCalled();
  });
  it('decodes commands and emits protected no-store responses', async () => {
    const { handlers, backend } = setup();
    const response = await handlers.create(createRequest());
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(adminNotificationCodec.decode(await response.json()).data.title).toBe(notice.title);
    expect(backend.create).toHaveBeenCalledWith(command);
  });
  it('returns safe conflict codes and never exposes raw errors or recipient IDs', async () => {
    const { handlers, backend } = setup();
    backend.create.mockImplementationOnce(async () => notificationErrorCodec.encode({ code: 'CONTENT_REVISION_CONFLICT' }) as never);
    expect((await handlers.create(createRequest())).status).toBe(409);
    backend.create.mockRejectedValueOnce(new Error('Recipient 123456789012345678 unavailable'));
    const response = await handlers.create(createRequest());
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain('123456789012345678');
  });
  it('deletes one revision and preserves conflict and retryable failures', async () => {
    const { handlers, backend } = setup();
    const response = await handlers.remove(deleteRequest(), id);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(deleteNotificationResultCodec.decode(await response.json()).data).toEqual({ id });
    expect(backend.remove).toHaveBeenCalledWith(id, deleteNotificationCommandCodec.encode({ expectedContentRevision: 1 }));
    backend.remove.mockResolvedValueOnce(notificationErrorCodec.encode({ code: 'CONTENT_REVISION_CONFLICT' }));
    expect((await handlers.remove(deleteRequest(), id)).status).toBe(409);
    backend.remove.mockRejectedValueOnce(new Error('Actor unavailable'));
    expect((await handlers.remove(deleteRequest(), id)).status).toBe(503);
  });
  it('rejects deletion before storage for an unauthorized administrator', async () => {
    const { handlers, backend } = setup({ requireAccess: async () => { throw new AccessRejection('FORBIDDEN'); } });
    expect((await handlers.remove(deleteRequest(), id)).status).toBe(403);
    expect(backend.remove).not.toHaveBeenCalled();
  });
  it('reports storage failures with the original RPC exception while expected rejections stay silent', async () => {
    const { handlers, backend, reports } = setup();
    backend.create.mockImplementationOnce(async () => notificationErrorCodec.encode({ code: 'CONTENT_REVISION_CONFLICT' }) as never);
    expect((await handlers.create(createRequest())).status).toBe(409);
    expect(reports).toEqual([]);

    const rpcFailure = Object.assign(new Error('Recipient 123456789012345678 unavailable'), { retryable: true });
    backend.create.mockRejectedValueOnce(rpcFailure);
    const failed = await handlers.create(createRequest());
    expect(failed.status).toBe(503);

    expect(reports).toEqual([
      expect.objectContaining({
        operation: 'notifications_create', code: 'UNAVAILABLE',
        // The RPC was sent: a lost or failed answer does not prove that nothing was written.
        notificationId: id, outcome: 'unknown',
        errorProjection: {
          kind: 'NotificationStorageError', classification: 'provider_transient', retryable: true,
          phase: 'notification_rpc',
        },
      }),
    ]);
    expect(reports[0]!.error.message).toBe('Notification administration storage failed');
    expect(reports[0]!.error.cause).toBe(rpcFailure);
    expect(await failed.text()).not.toContain('123456789012345678');
  });
  it('separates an unreadable peer result and pre-RPC failures in their reports', async () => {
    const accessFailure = new Error('Access store unavailable');
    const { handlers, backend, reports } = setup({
      requireAccess: vi.fn()
        .mockRejectedValueOnce(accessFailure)
        .mockResolvedValue(undefined),
    });

    expect((await handlers.create(createRequest())).status).toBe(503);
    expect(backend.create).not.toHaveBeenCalled();
    // A newer or older peer answered with a shape this build cannot decode.
    backend.remove.mockResolvedValueOnce({ schemaVersion: 99, data: {} });
    expect((await handlers.remove(deleteRequest(), id)).status).toBe(503);
    backend.get.mockRejectedValueOnce(new Error('Actor unavailable'));
    expect((await handlers.get(new Request(`https://example.com/workshop/api/admin/notifications/${id}`), id)).status).toBe(503);

    expect(reports).toEqual([
      expect.objectContaining({
        operation: 'notifications_create', outcome: 'not_submitted',
        errorProjection: expect.objectContaining({ phase: 'notification_access' }),
      }),
      expect.objectContaining({
        operation: 'notifications_remove', notificationId: id, outcome: 'unknown',
        errorProjection: expect.objectContaining({ phase: 'notification_result_decode' }),
      }),
      expect.objectContaining({
        operation: 'notifications_get', notificationId: id,
        errorProjection: expect.objectContaining({ phase: 'notification_rpc' }),
      }),
    ]);
    expect(reports[0]).not.toHaveProperty('notificationId');
    // Reads change nothing, so they carry no write outcome.
    expect(reports[2]).not.toHaveProperty('outcome');
  });
});
