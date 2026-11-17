import { describe, expect, it, vi } from 'vitest';

import { projectWorkshopCloudflareQueueApiFailure } from '@/platform/cloudflare-queue-api';

import { prepareWorkshopRegistryDeploymentHook } from './registry-metadata-hook';

const ACCOUNT_ID = 'a'.repeat(32);

describe('Workshop Registry deployment hook', () => {
  it('preflights the exact environment Queue and publishes current drift work', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({
        success: true,
        result: [{
          queue_id: 'registry-preview-id',
          queue_name: 'daoyuan-workshop-preview-registry-metadata',
        }],
        result_info: { page: 1, total_pages: 1 },
      }))
      .mockResolvedValueOnce(Response.json({ success: true }));

    const hook = await prepareWorkshopRegistryDeploymentHook({
      accountId: ACCOUNT_ID,
      apiToken: 'workers-build-token',
      target: 'preview',
    }, fetchMock);

    expect(fetchMock).toHaveBeenCalledOnce();
    await hook.publish();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [pushUrl, pushInit] = fetchMock.mock.calls[1] ?? [];
    expect(String(pushUrl)).toBe(
      `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}`
        + '/queues/registry-preview-id/messages',
    );
    expect(JSON.parse(String(pushInit?.body))).toEqual({
      body: {
        schemaVersion: 1,
        data: { kind: 'card_manifest_reconciliation' },
      },
      content_type: 'json',
    });
  });

  it('publishes a caller-selected wake-up for scoped verification', async () => {
    const requestId = '018f2000-0000-7000-8000-000000000001';
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({
        success: true,
        result: [{
          queue_id: 'registry-preview-id',
          queue_name: 'daoyuan-workshop-preview-registry-metadata',
        }],
        result_info: { page: 1, total_pages: 1 },
      }))
      .mockResolvedValueOnce(Response.json({ success: true }));

    const hook = await prepareWorkshopRegistryDeploymentHook({
      accountId: ACCOUNT_ID,
      apiToken: 'workers-build-token',
      target: 'preview',
      message: { kind: 'request_committed', requestId },
    }, fetchMock);
    await hook.publish();

    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)).body).toEqual({
      schemaVersion: 1,
      data: { kind: 'request_committed', requestId },
    });
  });

  it('fails before deployment when the token or Queue target is unavailable', async () => {
    await expect(prepareWorkshopRegistryDeploymentHook({
      accountId: ACCOUNT_ID,
      apiToken: null,
      target: 'production',
    })).rejects.toMatchObject({ name: 'ZodError', issues: [expect.objectContaining({ code: 'invalid_type' })] });

    const missingQueue = await prepareWorkshopRegistryDeploymentHook({
      accountId: ACCOUNT_ID,
      apiToken: 'workers-build-token',
      target: 'production',
    }, vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      success: true,
      result: [],
      result_info: { page: 1, total_pages: 1 },
    }))).catch((error: unknown) => error);
    expect(projectWorkshopCloudflareQueueApiFailure(missingQueue)).toMatchObject({
      code: 'QUEUE_INVENTORY_UNAVAILABLE', phase: 'inventory',
    });
  });
});
