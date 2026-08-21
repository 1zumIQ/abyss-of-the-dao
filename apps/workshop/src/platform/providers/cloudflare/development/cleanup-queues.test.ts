import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  projectWorkshopCleanupQueueFailure,
  sendWorkshopCleanupQueueMessage,
} from './cleanup-queues';

const accountId = 'a'.repeat(32);

function configureDevelopmentQueue(): void {
  vi.stubEnv('DAOYUAN_WORKSHOP_DEVELOPMENT_QUEUE_ACCOUNT_ID', accountId);
  vi.stubEnv('DAOYUAN_WORKSHOP_DEVELOPMENT_QUEUE_API_TOKEN', 'queue-token');
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Cloudflare development cleanup Queue HTTP transport', () => {
  it('classifies invalid runtime configuration without exposing values', async () => {
    const failure = sendWorkshopCleanupQueueMessage(
      'asset_expiry',
      { private: 'payload' },
    );
    const error = await failure.catch(cause => cause);

    expect(projectWorkshopCleanupQueueFailure(error)).toEqual({
      kind: 'WorkshopDevelopmentCleanupQueueError',
      code: 'DEVELOPMENT_QUEUE_CONFIGURATION_INVALID',
      phase: 'configuration',
    });
    await expect(failure).rejects.not.toThrow(/payload|token|undefined/u);
  });

  it('discovers the Preview Queue and pushes a JSON message', async () => {
    configureDevelopmentQueue();
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({
        success: true,
        result: [{
          queue_id: 'preview-expiry-id',
          queue_name: 'daoyuan-workshop-preview-asset-expiry',
        }],
        result_info: { page: 1, total_pages: 1 },
      }))
      .mockResolvedValueOnce(Response.json({ success: true }));
    vi.stubGlobal('fetch', fetchMock);

    await sendWorkshopCleanupQueueMessage(
      'asset_expiry',
      { schemaVersion: 1, data: { outboxId: 'example' } },
      { delaySeconds: 30 },
    );

    const [inventoryUrl, inventoryInit] = fetchMock.mock.calls[0] ?? [];
    expect(String(inventoryUrl)).toBe(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/queues?per_page=1000`,
    );
    expect(inventoryInit).toMatchObject({ method: 'GET', redirect: 'error' });
    expect(new Headers(inventoryInit?.headers).get('Authorization'))
      .toBe('Bearer queue-token');

    const [pushUrl, pushInit] = fetchMock.mock.calls[1] ?? [];
    expect(String(pushUrl)).toBe(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}`
        + '/queues/preview-expiry-id/messages',
    );
    expect(pushInit).toMatchObject({ method: 'POST', redirect: 'error' });
    expect(JSON.parse(String(pushInit?.body))).toEqual({
      body: { schemaVersion: 1, data: { outboxId: 'example' } },
      content_type: 'json',
      delay_seconds: 30,
    });
  });

  it('fails closed when the exact Preview Queue cannot be discovered', async () => {
    configureDevelopmentQueue();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      success: true,
      result: [],
      result_info: { page: 1, total_pages: 1 },
    }));
    vi.stubGlobal('fetch', fetchMock);

    const failure = sendWorkshopCleanupQueueMessage(
      'asset_expiry',
      { private: 'payload' },
    );
    const error = await failure.catch(cause => cause);

    await expect(failure).rejects.toThrow(
      'Cloudflare development Queue is unavailable',
    );
    expect(projectWorkshopCleanupQueueFailure(error)).toEqual({
      kind: 'WorkshopDevelopmentCleanupQueueError',
      code: 'QUEUE_INVENTORY_UNAVAILABLE',
      phase: 'inventory',
      providerStatus: 200,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retains an inventory request status without reading the provider body', async () => {
    configureDevelopmentQueue();
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(Response.json(
      { errors: [{ message: 'provider-secret-detail' }] },
      { status: 503 },
    )));

    const error = await sendWorkshopCleanupQueueMessage(
      'asset_expiry',
      { private: 'payload' },
    ).catch(cause => cause);

    expect(projectWorkshopCleanupQueueFailure(error)).toEqual({
      kind: 'WorkshopDevelopmentCleanupQueueError',
      code: 'QUEUE_INVENTORY_REQUEST_FAILED',
      phase: 'inventory',
      providerStatus: 503,
    });
    expect(JSON.stringify(projectWorkshopCleanupQueueFailure(error)))
      .not.toMatch(/provider-secret-detail|payload/u);
  });

  it('does not expose provider response details when push fails', async () => {
    configureDevelopmentQueue();
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({
        success: true,
        result: [{
          queue_id: 'preview-expiry-id',
          queue_name: 'daoyuan-workshop-preview-asset-expiry',
        }],
      }))
      .mockResolvedValueOnce(Response.json(
        { success: false, errors: [{ message: 'provider-secret-detail' }] },
        { status: 403 },
      ));
    vi.stubGlobal('fetch', fetchMock);

    const failure = sendWorkshopCleanupQueueMessage(
      'asset_expiry',
      { private: 'payload' },
    );
    await expect(failure).rejects.toThrow('Cloudflare Queue API request failed');
    await expect(failure).rejects.not.toThrow(/provider-secret-detail|payload/u);
    const error = await failure.catch(cause => cause);
    expect(projectWorkshopCleanupQueueFailure(error)).toEqual({
      kind: 'WorkshopDevelopmentCleanupQueueError',
      code: 'QUEUE_PUSH_FORBIDDEN',
      phase: 'push',
      providerStatus: 403,
    });
  });

  it('retains a non-forbidden push status without reading the provider body', async () => {
    configureDevelopmentQueue();
    vi.stubGlobal('fetch', vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({
        success: true,
        result: [{
          queue_id: 'preview-expiry-id',
          queue_name: 'daoyuan-workshop-preview-asset-expiry',
        }],
      }))
      .mockResolvedValueOnce(Response.json(
        { errors: [{ message: 'provider-secret-detail' }] },
        { status: 429 },
      )));

    const error = await sendWorkshopCleanupQueueMessage(
      'asset_expiry',
      { private: 'payload' },
    ).catch(cause => cause);

    expect(projectWorkshopCleanupQueueFailure(error)).toEqual({
      kind: 'WorkshopDevelopmentCleanupQueueError',
      code: 'QUEUE_PUSH_REQUEST_FAILED',
      phase: 'push',
      providerStatus: 429,
    });
    expect(JSON.stringify(projectWorkshopCleanupQueueFailure(error)))
      .not.toMatch(/provider-secret-detail|payload/u);
  });

  it('classifies an invalid successful push envelope', async () => {
    configureDevelopmentQueue();
    vi.stubGlobal('fetch', vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({
        success: true,
        result: [{
          queue_id: 'preview-expiry-id',
          queue_name: 'daoyuan-workshop-preview-asset-expiry',
        }],
      }))
      .mockResolvedValueOnce(Response.json({ success: false })));

    const error = await sendWorkshopCleanupQueueMessage(
      'asset_expiry',
      { private: 'payload' },
    ).catch(cause => cause);

    expect(projectWorkshopCleanupQueueFailure(error)).toEqual({
      kind: 'WorkshopDevelopmentCleanupQueueError',
      code: 'QUEUE_PUSH_RESPONSE_INVALID',
      phase: 'push',
      providerStatus: 200,
    });
  });

  it('does not expose a malformed successful response body', async () => {
    configureDevelopmentQueue();
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(
      new Response('provider-secret-detail', { status: 200 }),
    ));

    const failure = sendWorkshopCleanupQueueMessage(
      'asset_expiry',
      { private: 'payload' },
    );
    await expect(failure).rejects.toThrow('Cloudflare Queue API request failed');
    await expect(failure).rejects.not.toThrow(/provider-secret-detail|payload/u);
    const error = await failure.catch(cause => cause);
    expect(projectWorkshopCleanupQueueFailure(error)).toEqual({
      kind: 'WorkshopDevelopmentCleanupQueueError',
      code: 'QUEUE_INVENTORY_RESPONSE_INVALID',
      phase: 'inventory',
      providerStatus: 200,
    });
  });

  it('does not trust forged diagnostic fields', () => {
    expect(projectWorkshopCleanupQueueFailure({
      code: 'QUEUE_PUSH_FORBIDDEN',
      phase: 'push',
      providerStatus: 403,
      token: 'provider-secret-detail',
    })).toEqual({ kind: 'UnknownFailure' });
  });

  it('projects the immutable snapshot of an authentic error', async () => {
    const error = await sendWorkshopCleanupQueueMessage(
      'asset_expiry',
      { private: 'payload' },
    ).catch(cause => cause);
    Object.defineProperties(error as object, {
      code: { get: () => { throw new Error('hostile getter'); } },
      phase: { value: 'push' },
      providerStatus: { value: 403 },
    });

    expect(() => projectWorkshopCleanupQueueFailure(error)).not.toThrow();
    expect(projectWorkshopCleanupQueueFailure(error)).toEqual({
      kind: 'WorkshopDevelopmentCleanupQueueError',
      code: 'DEVELOPMENT_QUEUE_CONFIGURATION_INVALID',
      phase: 'configuration',
    });
  });
});
