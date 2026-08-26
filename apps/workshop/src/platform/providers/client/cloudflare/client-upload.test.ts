import { afterEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopR2ClientUploadGrantV1 } from '@/platform/blob/client';

import { uploadWorkshopImage } from './client-upload';

const pathname = 'quarantine/01890d57-02d8-7cc1-98a1-123456789a03/source';

function uploadGrant(): WorkshopR2ClientUploadGrantV1 {
  return {
    schemaVersion: 1,
    pathname,
    uploadUrl: 'https://upload.example.com/private/source',
    contentType: 'image/png',
    headers: {
      'Content-Type': 'image/png',
      'If-None-Match': '*',
    },
    callback: {
      url: 'https://preview.example.com/workshop/api/internal/blob/upload-completed',
      authorization: 'Bearer upload-completion',
    },
    tokenPayload: '01890d57-02d8-7cc1-98a1-123456789a03',
    stableObjectUrl: 'https://private.example.com/quarantine/source',
    stableDownloadUrl: 'https://private.example.com/quarantine/source?download=1',
    validUntil: Date.now() + 60_000,
  };
}

function stubUploadRequest(status = 200) {
  const listeners = new Map<string, () => void>();
  const request = {
    status,
    withCredentials: true,
    upload: { addEventListener: vi.fn() },
    open: vi.fn(),
    setRequestHeader: vi.fn(),
    addEventListener: vi.fn((type: string, listener: () => void) => {
      listeners.set(type, listener);
    }),
    getResponseHeader: vi.fn((name: string) => (
      name.toLowerCase() === 'etag' ? '"source-etag"' : null
    )),
    send: vi.fn(() => listeners.get('load')?.()),
  };
  vi.stubGlobal('XMLHttpRequest', vi.fn(function XMLHttpRequestMock() {
    return request;
  }));
  return request;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Cloudflare client image upload', () => {
  it.each([
    [
      'network rejection',
      () => Promise.reject(new TypeError('completion network failed')),
    ],
    [
      'server failure',
      () => Promise.resolve(new Response(null, { status: 503 })),
    ],
    [
      'invalid response',
      () => Promise.resolve(new Response('not-json', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })),
    ],
  ] as const)('continues after a committed PUT with %s', async (_label, completion) => {
    const request = stubUploadRequest();
    const callback = vi.spyOn(globalThis, 'fetch').mockImplementation(() => completion());
    const grant = uploadGrant();
    const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'source.png', {
      type: 'image/png',
    });

    await expect(uploadWorkshopImage(pathname, file, {
      handleUploadUrl: '/workshop/api/assets/uploads',
      clientPayload: grant.tokenPayload,
      uploadGrant: JSON.stringify(grant),
    })).resolves.toBeUndefined();

    expect(request.send).toHaveBeenCalledWith(file);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('rejects a failed PUT without invoking the completion callback', async () => {
    stubUploadRequest(503);
    const callback = vi.spyOn(globalThis, 'fetch');
    const grant = uploadGrant();
    const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'source.png', {
      type: 'image/png',
    });

    await expect(uploadWorkshopImage(pathname, file, {
      handleUploadUrl: '/workshop/api/assets/uploads',
      clientPayload: grant.tokenPayload,
      uploadGrant: JSON.stringify(grant),
    })).rejects.toThrow('R2 upload was rejected');

    expect(callback).not.toHaveBeenCalled();
  });
});
