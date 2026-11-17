import { afterEach, describe, expect, it, vi } from 'vitest';

import { registryMetadataQueueMessageCodec } from '@daoyuan/registry/domain/metadata-queue-message';

import { sendWorkshopRegistryMetadataQueueMessage } from './registry-metadata-queue';

const accountId = 'a'.repeat(32);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('development Registry metadata Queue transport', () => {
  it('targets only the Preview Registry metadata Queue', async () => {
    vi.stubEnv('DAOYUAN_WORKSHOP_DEVELOPMENT_QUEUE_ACCOUNT_ID', accountId);
    vi.stubEnv('DAOYUAN_WORKSHOP_DEVELOPMENT_QUEUE_API_TOKEN', 'queue-token');
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({
        success: true,
        result: [{
          queue_id: 'preview-registry-id',
          queue_name: 'daoyuan-workshop-preview-registry-metadata',
        }],
        result_info: { page: 1, total_pages: 1 },
      }))
      .mockResolvedValueOnce(Response.json({ success: true }));
    vi.stubGlobal('fetch', fetchMock);
    const message = registryMetadataQueueMessageCodec.encode({
      kind: 'request_committed',
      requestId: '019b1022-8a8e-7a86-96e8-3d458ac39e01',
    });

    await sendWorkshopRegistryMetadataQueueMessage(
      message,
      { delaySeconds: 15 },
    );

    const [pushUrl, pushInit] = fetchMock.mock.calls[1] ?? [];
    expect(String(pushUrl)).toBe(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}`
        + '/queues/preview-registry-id/messages',
    );
    expect(JSON.parse(String(pushInit?.body))).toEqual({
      body: message,
      content_type: 'json',
      delay_seconds: 15,
    });
  });
});
