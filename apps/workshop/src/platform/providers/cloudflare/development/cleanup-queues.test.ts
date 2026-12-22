import { afterEach, describe, expect, it, vi } from 'vitest';

import { sendWorkshopCleanupQueueMessage } from './cleanup-queues';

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

    expect(error).toMatchObject({
      _tag: 'WorkshopCloudflareQueueApiError',
      code: 'QUEUE_CONFIGURATION_INVALID',
      stage: 'configuration',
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
    expect(inventoryInit).toMatchObject({ method: 'GET', redirect: 'manual' });
    expect(new Headers(inventoryInit?.headers).get('Authorization'))
      .toBe('Bearer queue-token');

    const [pushUrl, pushInit] = fetchMock.mock.calls[1] ?? [];
    expect(String(pushUrl)).toBe(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}`
        + '/queues/preview-expiry-id/messages',
    );
    expect(pushInit).toMatchObject({ method: 'POST', redirect: 'manual' });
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

    expect(error).toMatchObject({
      _tag: 'WorkshopCloudflareQueueApiError',
      code: 'QUEUE_INVENTORY_UNAVAILABLE',
      stage: 'inventory',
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

    expect(error).toMatchObject({
      _tag: 'WorkshopCloudflareQueueApiError',
      code: 'QUEUE_INVENTORY_REQUEST_FAILED',
      stage: 'inventory',
      providerStatus: 503,
    });
    expect(JSON.stringify(error))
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
    await expect(failure).rejects.not.toThrow(/provider-secret-detail|payload/u);
    const error = await failure.catch(cause => cause);
    expect(error).toMatchObject({
      _tag: 'WorkshopCloudflareQueueApiError',
      code: 'QUEUE_PUSH_FORBIDDEN',
      stage: 'push',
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

    expect(error).toMatchObject({
      _tag: 'WorkshopCloudflareQueueApiError',
      code: 'QUEUE_PUSH_REQUEST_FAILED',
      stage: 'push',
      providerStatus: 429,
    });
    expect(JSON.stringify(error))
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

    expect(error).toMatchObject({
      _tag: 'WorkshopCloudflareQueueApiError',
      code: 'QUEUE_PUSH_RESPONSE_INVALID',
      stage: 'push',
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
    await expect(failure).rejects.not.toThrow(/provider-secret-detail|payload/u);
    const error = await failure.catch(cause => cause);
    expect(error).toMatchObject({
      _tag: 'WorkshopCloudflareQueueApiError',
      code: 'QUEUE_INVENTORY_RESPONSE_INVALID',
      stage: 'inventory',
      providerStatus: 200,
    });
  });
});
