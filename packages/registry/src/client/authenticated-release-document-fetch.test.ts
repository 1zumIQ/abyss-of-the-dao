import { describe, expect, it } from 'vitest';

import { runPromise } from '@daoyuan/effect-kit/run';

import {
  WorkshopConsumerReleaseDocumentReadError,
  readReleaseDocumentBytes,
} from './authenticated-release-document-fetch';

describe('authenticated consumer ReleaseDocument fetch', () => {
  it('maps representation failures to its privacy-safe domain error', async () => {
    await expect(runPromise(readReleaseDocumentBytes({
      url: 'https://workshop-content.example/release.json',
      byteLength: 2,
    }, {
      fetch: async () => new Response(new Uint8Array([1, 2]), {
        status: 200,
        headers: {
          'Content-Type': 'text/plain',
          'Content-Length': '2',
        },
      }),
      signal: new AbortController().signal,
    }))).rejects.toBeInstanceOf(WorkshopConsumerReleaseDocumentReadError);
  });

  it('preserves abort so the owning session can distinguish cancellation', async () => {
    const controller = new AbortController();
    const reason = new DOMException('deadline', 'AbortError');
    controller.abort(reason);
    await expect(runPromise(readReleaseDocumentBytes({
      url: 'https://workshop-content.example/release.json',
      byteLength: 2,
    }, {
      fetch: async () => {
        throw new Error('must not fetch');
      },
      signal: controller.signal,
    }))).rejects.toBe(reason);
  });
});
