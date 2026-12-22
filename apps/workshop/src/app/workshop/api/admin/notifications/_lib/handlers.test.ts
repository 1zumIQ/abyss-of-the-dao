import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminNotificationCodec, sendNotificationCommandCodec, notificationSendRequestCodec, notificationSendResultCodec, deleteNotificationCommandCodec, deleteNotificationResultCodec, notificationErrorCodec } from '@daoyuan/notifications/contracts';
import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { configureWorkshopServerObservability, reportWorkshopServerFailure } from '@daoyuan/workshop-observability/server';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';
import {
  collectFailureReports,
  enabledWorkshopEnvironment,
  fromForeignOrigin,
  jsonMutationRequest,
} from '@/app/workshop/api/_lib/__tests__/handler-http';
import { createWorkshopNotificationAdministrationHandlers, createWorkshopNotificationSenderReader } from './handlers';

afterEach(() => {
  installWorkshopFailureReporter(() => undefined);
  vi.restoreAllMocks();
});

const id = '8ca6f7fc-fae0-4469-baf8-59b8fe076d60';
const notice = { id, title: 'Site update', body: 'News', polls: [], closesAt: null, audience: 'global' as const, publishedAt: 1, contentRevision: 1 };
const sender = { key: 'administrator:pub_v1_baize', kind: 'administrator' as const, name: '白泽', username: 'baize' };
const command = sendNotificationCommandCodec.encode({ batchId: id, title: notice.title, body: notice.body, polls: [], closesAt: null, audience: { type: 'global' } });

function setup(overrides: Partial<Parameters<typeof createWorkshopNotificationAdministrationHandlers>[0]> = {}) {
  const backend = { announcements: vi.fn(async () => null), messages: vi.fn(async () => null), get: vi.fn(async () => adminNotificationCodec.encode(notice)), send: vi.fn(async (_request: unknown): Promise<unknown> => notificationSendResultCodec.encode({ batchId: id, count: 1, first: notice })), retract: vi.fn(async () => null), senders: vi.fn(async () => null), pauseSender: vi.fn(async () => null), edit: vi.fn(async () => adminNotificationCodec.encode(notice)), remove: vi.fn(async (): Promise<unknown> => deleteNotificationResultCodec.encode({ id })) };
  const requireAccess = vi.fn(async () => undefined);
  const handlers = createWorkshopNotificationAdministrationHandlers({ environment: enabledWorkshopEnvironment, requireAccess, parseJson: async (request, schema) => ({ ok: true, value: schema.parse(await request.json() as unknown) }), readSender: async () => sender, people: { byDiscordIds: async () => [], search: async () => [], roleMembers: async () => [] }, backend, ...overrides });
  return { handlers, backend, requireAccess };
}
const globalSend = () => jsonMutationRequest('/workshop/api/admin/notifications/sends', command);
const deleteRequest = () => jsonMutationRequest(`/workshop/api/admin/notifications/${id}`, deleteNotificationCommandCodec.encodeJson({ expectedContentRevision: 1 }), { method: 'DELETE' });

describe('Workshop notification sender', () => {
  it('names the signed-in administrator by profile and keys them by publisher ID', async () => {
    const read = createWorkshopNotificationSenderReader(
      { readActor: async () => ({ publisherId: 'pub_v1_baize' }) },
      { byPublisherId: async (publisherId) => (publisherId === 'pub_v1_baize' ? { displayName: '白泽', username: 'baize' } : null) },
    );
    await expect(read(new Request('https://example.com'), {})).resolves.toEqual(sender);
    const anonymous = createWorkshopNotificationSenderReader({ readActor: async () => null }, { byPublisherId: async () => null });
    await expect(anonymous(new Request('https://example.com'), {})).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('Workshop notification administration binding', () => {
  it('fails closed unless the Workshop zone is enabled', async () => {
    const { handlers, backend, requireAccess } = setup({ environment: {} });
    expect((await handlers.send(globalSend())).status).toBe(404);
    expect(backend.send).not.toHaveBeenCalled();
    expect(requireAccess).not.toHaveBeenCalled();
  });
  it('hides a cross-site mutation and reports a site origin no mutation can pass', async () => {
    const { handlers, requireAccess } = setup();
    expect((await handlers.send(fromForeignOrigin(globalSend()))).status).toBe(404);

    const reports = collectFailureReports();
    const unconfigured = setup({ environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' }, requireAccess });
    const response = await unconfigured.handlers.send(globalSend());
    expect(response.status).toBe(503);
    expect(notificationErrorCodec.decode(await response.json()).data.code).toBe('UNAVAILABLE');
    expect(reports).toMatchObject([{ operation: 'notifications_send', error: { classification: 'configuration' } }]);
    expect(requireAccess).not.toHaveBeenCalled();
  });
  it('maps Workshop identity rejections before invoking storage', async () => {
    const { handlers, backend } = setup({ requireAccess: async () => { throw new WorkshopIdentityError('FORBIDDEN', 'Denied'); } });
    expect((await handlers.send(globalSend())).status).toBe(403);
    const anonymous = setup({ requireAccess: async () => { throw new WorkshopIdentityError('AUTHENTICATION_REQUIRED', 'Sign in'); } });
    expect((await anonymous.handlers.send(globalSend())).status).toBe(401);
    expect(backend.send).not.toHaveBeenCalled();
  });
  it('emits Workshop browser JSON with protected no-store headers', async () => {
    const { handlers, backend } = setup();
    const response = await handlers.send(globalSend());
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow, noarchive');
    expect(notificationSendResultCodec.decode(await response.json()).data.first.title).toBe(notice.title);
    expect(notificationSendRequestCodec.decode(backend.send.mock.lastCall?.[0]).data).toMatchObject({ batchId: id, sender, audience: { type: 'global' } });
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
    backend.send.mockImplementationOnce(async () => notificationErrorCodec.encode({ code: 'CONTENT_REVISION_CONFLICT' }) as never);
    expect((await handlers.send(globalSend())).status).toBe(409);
    expect(reports).toEqual([]);

    const rpcFailure = Object.assign(new Error('Recipient 123456789012345678 unavailable'), {
      retryable: true, overloaded: false, remote: true,
    });
    backend.send.mockRejectedValueOnce(rpcFailure);
    const failed = await handlers.send(globalSend());
    expect(failed.status).toBe(503);

    expect(reports).toEqual([
      expect.objectContaining({
        boundary: 'http', subsystem: 'administration', operation: 'notifications_send',
        method: 'POST', httpStatus: 503, httpCode: 'UNAVAILABLE',
        // The RPC was sent: a lost or failed answer does not prove that nothing was written.
        workItemId: id, outcome: 'unknown',
        error: {
          kind: 'NotificationStorageError', classification: 'provider_transient', retryable: true,
          phase: 'notification_rpc',
        },
      }),
    ]);
    expect(failed.headers.get('X-Workshop-Failure-Id')).toBe(reports[0]!.failureId);
    expect((exceptions[0] as Error).cause).toBe(rpcFailure);
    expect(JSON.parse(String(output.mock.calls[0]![0]))).toMatchObject({
      failureId: reports[0]!.failureId,
      exception: {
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

    expect((await handlers.send(globalSend())).status).toBe(503);
    expect(backend.send).not.toHaveBeenCalled();
    // A newer or older peer answered with a shape this build cannot decode.
    backend.remove.mockResolvedValueOnce({ schemaVersion: 99, data: {} });
    expect((await handlers.remove(deleteRequest(), id)).status).toBe(503);
    backend.get.mockRejectedValueOnce(new Error('Actor unavailable'));
    expect((await handlers.get(new Request(`https://example.com/workshop/api/admin/notifications/${id}`), id)).status).toBe(503);

    expect(reports).toEqual([
      expect.objectContaining({
        operation: 'notifications_send', outcome: 'not_submitted',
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
