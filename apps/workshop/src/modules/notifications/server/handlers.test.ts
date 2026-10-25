import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminNotificationCodec, createNotificationCommandCodec, deleteNotificationCommandCodec, deleteNotificationResultCodec, notificationErrorCodec } from '@daoyuan/notifications/contracts';
import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain/contracts';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure';
import { configureWorkshopServerObservability, reportWorkshopServerFailure } from '@daoyuan/workshop-observability/server';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';
import { createNotificationAdministrationHandlers } from './handlers';

afterEach(() => {
  installWorkshopFailureReporter(() => undefined);
  vi.restoreAllMocks();
});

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
  it('reports storage failures with the original RPC exception while expected rejections stay silent', async () => {
    const reports: SanitizedWorkshopFailure[] = [];
    const exceptions: unknown[] = [];
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    configureWorkshopServerObservability();
    installWorkshopFailureReporter((error, context) => {
      exceptions.push(error);
      const report = reportWorkshopServerFailure(error, 'cloudflare-worker', context);
      if (report) reports.push(report);
      return report;
    });
    const { handlers, backend } = setup();
    backend.create.mockImplementationOnce(async () => notificationErrorCodec.encode({ code: 'CREATE_INTENT_CONFLICT' }) as never);
    expect((await handlers.create(createRequest())).status).toBe(409);
    expect(reports).toEqual([]);

    const rpcFailure = Object.assign(new Error('Recipient 123456789012345678 unavailable'), {
      retryable: true, overloaded: false, remote: true,
    });
    backend.create.mockRejectedValueOnce(rpcFailure);
    const failed = await handlers.create(createRequest());
    expect(failed.status).toBe(503);
    backend.remove.mockResolvedValueOnce(notificationErrorCodec.encode({ code: 'DISCOVERY_UPDATE_FAILED' }));
    expect((await handlers.remove(deleteRequest(), id)).status).toBe(503);

    expect(reports).toEqual([
      expect.objectContaining({
        boundary: 'http', subsystem: 'administration', operation: 'notifications_create',
        method: 'POST', httpStatus: 503, httpCode: 'UNAVAILABLE',
        // The RPC was sent: a lost or failed answer does not prove that nothing was written.
        workItemId: id, outcome: 'unknown',
        error: {
          kind: 'NotificationStorageError', classification: 'provider_transient', retryable: true,
          phase: 'notification_rpc',
        },
      }),
      expect.objectContaining({
        operation: 'notifications_remove', httpCode: 'DISCOVERY_UPDATE_FAILED',
        workItemId: id, outcome: 'unknown',
        error: { kind: 'NotificationStorageResult', code: 'DISCOVERY_UPDATE_FAILED' },
      }),
    ]);
    expect(failed.headers.get('X-Workshop-Failure-Id')).toBe(reports[0]!.failureId);
    expect((exceptions[0] as Error).cause).toBe(rpcFailure);
    expect(JSON.parse(String(output.mock.calls[0]![0]))).toMatchObject({
      failureId: reports[0]!.failureId,
      exception: {
        message: 'Notification administration storage failed',
        cause: { message: 'Recipient 123456789012345678 unavailable', properties: { retryable: true, remote: true } },
      },
    });
    expect(await failed.text()).not.toContain('123456789012345678');
  });
  it('separates an unreadable peer result and pre-RPC failures in their reports', async () => {
    const reports: SanitizedWorkshopFailure[] = [];
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    configureWorkshopServerObservability();
    installWorkshopFailureReporter((error, context) => {
      const report = reportWorkshopServerFailure(error, 'cloudflare-worker', context);
      if (report) reports.push(report);
      return report;
    });
    const accessFailure = new Error('Access store unavailable');
    const { handlers, backend } = setup({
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
        error: expect.objectContaining({ phase: 'notification_access' }),
      }),
      expect.objectContaining({
        operation: 'notifications_remove', workItemId: id, outcome: 'unknown',
        error: expect.objectContaining({ phase: 'notification_result_decode', classification: 'schema_validation' }),
      }),
      expect.objectContaining({
        operation: 'notifications_get', workItemId: id,
        error: expect.objectContaining({ phase: 'notification_rpc' }),
      }),
    ]);
    expect(reports[0]).not.toHaveProperty('workItemId');
    // Reads change nothing, so they carry no write outcome.
    expect(reports[2]).not.toHaveProperty('outcome');
  });
});
