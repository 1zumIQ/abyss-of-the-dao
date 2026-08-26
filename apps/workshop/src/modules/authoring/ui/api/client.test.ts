import { afterEach, describe, expect, it, vi } from 'vitest';

const blob = vi.hoisted(() => ({
  put: vi.fn(),
  upload: vi.fn(),
}));

vi.mock('@vercel/blob/client', () => ({
  put: blob.put,
  upload: blob.upload,
}));

import {
  getBasicSection,
} from './basic';
import { uploadAndAttachImage } from './image-upload';
import { createNextVersionDraft } from './packages';
import { submitDraft } from './release';
import {
  presentWorkshopAuthoringFailure,
  WorkshopAuthoringValidationError,
  WorkshopAuthoringApiError,
} from './request';
import {
  DraftMutationRequestError,
  DraftRevisionConflictError,
} from '../state/draft-mutation-coordinator';

const draftId = '01890d57-02d8-7cc1-98a1-123456789a01';
const validationRunId = '01890d57-02d8-7cc1-98a1-123456789a02';

const validationIdentity = Object.freeze({
  purpose: 'draft_gate' as const,
  validationRunId,
  revision: 7,
  rulesetVersion: 'workshop-v1',
  matchesDraftRevision: true,
  staleReasons: [],
  isStale: false,
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  blob.put.mockReset();
  blob.upload.mockReset();
});

describe('Workshop authoring failure presentation', () => {
  it('uses safe shared copy for server and uncertain mutation failures', () => {
    expect(presentWorkshopAuthoringFailure(
      new WorkshopAuthoringApiError(403, 'PRIVATE', 'private server detail'),
      '操作未完成',
    )).toBe('当前账号没有执行这项操作的权限。');
    expect(presentWorkshopAuthoringFailure(
      new DraftMutationRequestError('private server detail', true),
      '操作未完成',
    )).toBe('操作结果尚未确认，请重新读取最新状态后再继续。');
    expect(presentWorkshopAuthoringFailure(
      new DraftRevisionConflictError('private server detail'),
      '操作未完成',
    )).toBe('草稿已在其它页面更新，请重新读取最新版本。');
    expect(presentWorkshopAuthoringFailure(
      new Error('private server detail'),
      '操作未完成',
    )).toBe('操作未完成');
  });

  it('preserves local validation guidance', () => {
    expect(presentWorkshopAuthoringFailure(
      new WorkshopAuthoringValidationError('图片文件不能为空。'),
      '图片上传失败',
    )).toBe('图片文件不能为空。');
    expect(presentWorkshopAuthoringFailure(
      new TypeError('Expected a canonical Workshop CSS path'),
      '操作失败',
    )).toBe('操作失败');
  });

  it.each([
    ['MUTABLE_DRAFT_QUOTA_EXCEEDED', '未发布内容额度'],
    ['PRIVATE_BLOB_QUOTA_EXCEEDED', '图片空间'],
    ['SOURCE_SIZE_EXCEEDED', '原始图片文件'],
    ['NORMALIZED_SIZE_EXCEEDED', '规范化后的文件'],
    ['NORMALIZATION_FAILED', '服务端未能完成图片规范化'],
    ['NORMALIZATION_PROVIDER_UNAVAILABLE', '图片处理服务暂时不可用'],
  ])('distinguishes the %s authoring failure', (code, visibleGuidance) => {
    expect(presentWorkshopAuthoringFailure(
      new WorkshopAuthoringApiError(413, code, 'private server detail'),
      '操作未完成',
    )).toContain(visibleGuidance);
  });
});

describe('Workshop authoring validation client', () => {
  it.each([
    [
      422,
      {
        outcome: 'validation_blocked' as const,
        validation: {
          ...validationIdentity,
          status: 'completed' as const,
          summary: {
            errorCount: 1,
            warningCount: 0,
            infoCount: 0,
            gate: 'blocked' as const,
          },
          canSubmit: false,
        },
      },
    ],
    [
      503,
      {
        outcome: 'validation_failed' as const,
        validation: {
          ...validationIdentity,
          status: 'failed' as const,
          failure: {
            code: 'rule_execution_failed' as const,
            message: 'Validation infrastructure failed.',
            retryable: true,
          },
          canSubmit: false,
        },
      },
    ],
  ] as const)(
    'decodes the structured submission outcome carried by HTTP %s',
    async (status, outcome) => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
        schemaVersion: 1,
        data: outcome,
      }), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }));

      await expect(submitDraft(draftId, 7)).resolves.toEqual(outcome);
    },
  );
});

describe('Workshop authoring browser transport compatibility', () => {
  const basic = {
    draftId,
    revision: 7,
    version: '1.0.0',
    displayName: 'Snow',
    summary: 'A package',
    updatedAt: '2030-01-01T00:00:00.000Z',
  };

  it('strips same-version envelope and data additions from a newer server', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      schemaVersion: 1,
      envelopeAddition: true,
      data: { ...basic, sameVersionAddition: true },
    }), {
      headers: { 'Content-Type': 'application/json' },
    }));

    await expect(getBasicSection(draftId)).resolves.toEqual(basic);
  });

  it('fails closed on an unknown future response version', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      schemaVersion: 2,
      data: basic,
    }), {
      headers: { 'Content-Type': 'application/json' },
    }));

    await expect(getBasicSection(draftId))
      .rejects.toThrow('服务器返回了不兼容的 Workshop 数据');
  });
});

describe('Workshop published package editing transport', () => {
  it('ends an unresponsive next-version command as an uncertain mutation', async () => {
    const timeout = new AbortController();
    const timeoutReason = new DOMException(
      'The operation timed out.',
      'TimeoutError',
    );
    const timeoutSignal = vi.spyOn(AbortSignal, 'timeout')
      .mockReturnValue(timeout.signal);
    vi.spyOn(globalThis, 'fetch').mockImplementation((_input, init) => (
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(init.signal?.reason);
        }, { once: true });
      })
    ));

    const request = createNextVersionDraft(
      '01890d57-02d8-7cc1-98a1-123456789a05',
    );
    timeout.abort(timeoutReason);

    await expect(request).rejects.toMatchObject({
      name: 'DraftMutationRequestError',
      uncertain: true,
    });
    expect(timeoutSignal).toHaveBeenCalledWith(15_000);
  });
});

describe('Workshop authoring image upload preflight', () => {
  const uploadIntentId = '01890d57-02d8-7cc1-98a1-123456789a03';
  const begunEnvelope = (uploadGrant: string) => ({
    schemaVersion: 1,
    data: {
      uploadIntentId,
      serverChosenUploadPathname: `quarantine/${uploadIntentId}/source`,
      status: 'reserved',
      expiresAt: '2030-01-01T00:00:00.000Z',
      maximumSizeInBytes: 10 * 1024 * 1024,
      allowedMediaTypes: ['image/jpeg', 'image/png', 'image/webp'],
      uploadGrant,
    },
  });

  function validFile(): File {
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({
      close: vi.fn(),
      height: 1,
      width: 1,
    }));
    return new File(
      [new Uint8Array([0x89, 0x50, 0x4e, 0x47])],
      'source.png',
      { type: 'image/png' },
    );
  }

  it('uses a precommit grant and preserves the upload error when cancellation fails', async () => {
    const originalError = new Error('provider upload failed');
    blob.put.mockRejectedValue(originalError);
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const pathname = String(input);
      if (pathname === '/workshop/api/assets/upload-intents') {
        const command = JSON.parse(String(init?.body)) as { data: Record<string, unknown> };
        expect(command.data.declaredMediaType).toBe('image/png');
        return new Response(JSON.stringify(begunEnvelope('opaque-precommit-grant')), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (pathname.endsWith('/cancel')) throw new TypeError('cancellation network failed');
      throw new Error(`Unexpected request: ${pathname}`);
    });

    await expect(uploadAndAttachImage({
      draftId,
      expectedRevision: 7,
      file: validFile(),
      operation: { kind: 'create', label: 'Source', path: 'assets/source.webp' },
    })).rejects.toBe(originalError);

    expect(blob.put).toHaveBeenCalledWith(
      `quarantine/${uploadIntentId}/source`,
      expect.any(File),
      expect.objectContaining({ token: 'opaque-precommit-grant', multipart: false }),
    );
    expect(blob.upload).not.toHaveBeenCalled();
    expect(fetch.mock.calls.some(([pathname]) => String(pathname).endsWith('/cancel'))).toBe(true);
    expect(fetch.mock.calls.some(([pathname]) => String(pathname).endsWith('/uploads'))).toBe(false);
  });

  it('leaves normalization failure recovery to the server without cancelling', async () => {
    blob.put.mockResolvedValue({});
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const pathname = String(input);
      if (pathname === '/workshop/api/assets/upload-intents') {
        return new Response(JSON.stringify(begunEnvelope('opaque-precommit-grant')), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (pathname.endsWith('/normalize')) {
        return new Response(JSON.stringify({
          schemaVersion: 1,
          data: {
            code: 'NORMALIZATION_FAILED',
            message: 'Image normalization failed',
          },
        }), {
          status: 422,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected request: ${pathname}`);
    });

    await expect(uploadAndAttachImage({
      draftId,
      expectedRevision: 7,
      file: validFile(),
      operation: { kind: 'create', label: 'Source', path: 'assets/source.webp' },
    })).rejects.toMatchObject({
      name: 'WorkshopAuthoringApiError',
      code: 'NORMALIZATION_FAILED',
      status: 422,
    });

    expect(blob.put).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls.some(([pathname]) => String(pathname).endsWith('/normalize'))).toBe(true);
    expect(fetch.mock.calls.some(([pathname]) => String(pathname).endsWith('/cancel'))).toBe(false);
    expect(fetch.mock.calls.some(([pathname]) => String(pathname).endsWith('/attach'))).toBe(false);
  });

  it('treats provider unavailability as a committed server failure without cancelling', async () => {
    blob.put.mockResolvedValue({});
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const pathname = String(input);
      if (pathname === '/workshop/api/assets/upload-intents') {
        return new Response(JSON.stringify(begunEnvelope('opaque-precommit-grant')), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (pathname.endsWith('/normalize')) {
        return new Response(JSON.stringify({
          schemaVersion: 1,
          data: {
            code: 'NORMALIZATION_PROVIDER_UNAVAILABLE',
            message: 'Image normalization provider is temporarily unavailable',
          },
        }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected request: ${pathname}`);
    });

    await expect(uploadAndAttachImage({
      draftId,
      expectedRevision: 7,
      file: validFile(),
      operation: { kind: 'create', label: 'Source', path: 'assets/source.webp' },
    })).rejects.toMatchObject({
      name: 'WorkshopAuthoringApiError',
      code: 'NORMALIZATION_PROVIDER_UNAVAILABLE',
      status: 503,
    });

    expect(fetch.mock.calls.some(([pathname]) => String(pathname).endsWith('/cancel'))).toBe(false);
    expect(fetch.mock.calls.some(([pathname]) => String(pathname).endsWith('/attach'))).toBe(false);
  });

  it('rejects a begin response without the required precommit grant', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const pathname = String(input);
      if (pathname === '/workshop/api/assets/upload-intents') {
        const response = begunEnvelope('opaque-precommit-grant');
        return new Response(JSON.stringify({
          ...response,
          data: { ...response.data, uploadGrant: undefined },
        }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected request: ${pathname}`);
    });

    await expect(uploadAndAttachImage({
      draftId,
      expectedRevision: 7,
      file: validFile(),
      operation: { kind: 'create', label: 'Source', path: 'assets/source.webp' },
    })).rejects.toThrow('不兼容');

    expect(blob.upload).not.toHaveBeenCalled();
    expect(blob.put).not.toHaveBeenCalled();
  });

  it('rejects invalid source dimensions before creating an intent or uploading bytes', async () => {
    const close = vi.fn();
    const decode = vi.fn().mockResolvedValue({
      close,
      height: 5_000,
      width: 8_001,
    });
    vi.stubGlobal('createImageBitmap', decode);
    const fetch = vi.spyOn(globalThis, 'fetch');
    const file = new File(
      [new Uint8Array([0x89, 0x50, 0x4e, 0x47])],
      'oversized.png',
      { type: 'image/png' },
    );

    await expect(uploadAndAttachImage({
      draftId,
      expectedRevision: 7,
      file,
      operation: {
        kind: 'create',
        label: 'Oversized',
        path: 'assets/oversized.webp',
      },
    })).rejects.toThrow('图片总像素不能超过 40000000');

    expect(decode).toHaveBeenCalledWith(file);
    expect(close).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
    expect(blob.upload).not.toHaveBeenCalled();
  });

  it('rejects an invalid media declaration without decoding or network I/O', async () => {
    const decode = vi.fn();
    vi.stubGlobal('createImageBitmap', decode);
    const fetch = vi.spyOn(globalThis, 'fetch');
    const file = new File(['not an image'], 'source.gif', { type: 'image/gif' });

    await expect(uploadAndAttachImage({
      draftId,
      expectedRevision: 7,
      file,
      operation: {
        kind: 'create',
        label: 'Invalid',
        path: 'assets/invalid.webp',
      },
    })).rejects.toThrow('仅支持 JPEG、PNG 或 WebP 图片');

    expect(decode).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(blob.upload).not.toHaveBeenCalled();
  });
});
