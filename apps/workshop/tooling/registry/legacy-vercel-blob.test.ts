import { describe, expect, it, type MockedFunction, vi } from 'vitest';
import type { GetBlobResult } from '@vercel/blob';

import {
  buildPrivateImageBlobPathname,
  buildRegistryCurrentBlobPathname,
  WorkshopBlobReadIntegrityError,
} from '@daoyuan/blob/workshop';
import {
  WorkshopBlobBodyTimeoutError,
  WorkshopBlobOperationTimeoutError,
} from '@daoyuan/blob/workshop/server';

import {
  createLegacyVercelRegistryReadinessBlobPort,
  LEGACY_VERCEL_BLOB_OPERATION_TIMEOUT_MS,
  LegacyVercelBlobConfigurationError,
  resolveLegacyVercelBlobConfig,
  type LegacyVercelBlobReadOperations,
} from './legacy-vercel-blob';

const config = {
  environment: 'preview' as const,
  publicToken: 'public-token',
  privateToken: 'private-token',
};
const pathname = buildPrivateImageBlobPathname({
  packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac37f01',
  draftId: '019b1022-8a8e-7a86-96e8-3d458ac37f02',
  privateObjectId: '019b1022-8a8e-7a86-96e8-3d458ac37f03',
  sha256: 'a'.repeat(64),
});
const registryCurrentPathname = buildRegistryCurrentBlobPathname();

const blobMetadata = {
  pathname,
  url: 'https://blob.example/object',
  downloadUrl: 'https://blob.example/object?download=1',
  contentType: 'image/webp',
  contentDisposition: 'inline',
  etag: 'etag',
  cacheControl: 'public, max-age=60',
  size: 3,
  uploadedAt: new Date(0),
};

function successfulGet(
  stream: ReadableStream<Uint8Array> = new ReadableStream({
    start(controller) {
      controller.enqueue(Uint8Array.from([1, 2, 3]));
      controller.close();
    },
  }),
): GetBlobResult {
  return {
    statusCode: 200,
    stream,
    headers: new Headers(),
    blob: blobMetadata,
  } as GetBlobResult;
}

function operationMocks(): {
  operations: LegacyVercelBlobReadOperations;
  get: MockedFunction<LegacyVercelBlobReadOperations['get']>;
} {
  const get = vi.fn<LegacyVercelBlobReadOperations['get']>()
    .mockImplementation(async () => successfulGet());
  return { operations: { get }, get };
}

const previewPublicToken = 'vercel_blob_rw_preview_public_secret';
const previewPrivateToken = 'vercel_blob_rw_preview_private_secret';
const productionPublicToken = 'vercel_blob_rw_production_public_secret';
const productionPrivateToken = 'vercel_blob_rw_production_private_secret';
const allTokens = {
  BLOB_PUBLIC_WORKSHOP_PREVIEW_READ_WRITE_TOKEN: previewPublicToken,
  BLOB_PRIVATE_WORKSHOP_PREVIEW_READ_WRITE_TOKEN: previewPrivateToken,
  BLOB_PUBLIC_WORKSHOP_READ_WRITE_TOKEN: productionPublicToken,
  BLOB_PRIVATE_WORKSHOP_READ_WRITE_TOKEN: productionPrivateToken,
};

describe('legacy Vercel Blob adoption configuration', () => {
  it.each([
    ['preview', previewPublicToken, previewPrivateToken],
    ['production', productionPublicToken, productionPrivateToken],
  ] as const)('selects only the %s stores', (target, publicToken, privateToken) => {
    expect(resolveLegacyVercelBlobConfig(target, allTokens)).toEqual({
      environment: target,
      publicToken,
      privateToken,
    });
  });

  it('fails closed instead of using the other environment token', () => {
    expect(() => resolveLegacyVercelBlobConfig('production', {
      BLOB_PUBLIC_WORKSHOP_PREVIEW_READ_WRITE_TOKEN: previewPublicToken,
      BLOB_PRIVATE_WORKSHOP_PREVIEW_READ_WRITE_TOKEN: previewPrivateToken,
    })).toThrow(LegacyVercelBlobConfigurationError);
  });

  it('rejects a shared public/private credential', () => {
    expect(() => resolveLegacyVercelBlobConfig('preview', {
      BLOB_PUBLIC_WORKSHOP_PREVIEW_READ_WRITE_TOKEN: previewPublicToken,
      BLOB_PRIVATE_WORKSHOP_PREVIEW_READ_WRITE_TOKEN: previewPublicToken,
    })).toThrow(LegacyVercelBlobConfigurationError);
  });

  it('does not leak malformed token values', () => {
    const secret = 'must-not leak';
    try {
      resolveLegacyVercelBlobConfig('preview', {
        BLOB_PUBLIC_WORKSHOP_PREVIEW_READ_WRITE_TOKEN: secret,
        BLOB_PRIVATE_WORKSHOP_PREVIEW_READ_WRITE_TOKEN: previewPrivateToken,
      });
      throw new Error('Expected configuration failure');
    } catch (error) {
      expect(error).toBeInstanceOf(LegacyVercelBlobConfigurationError);
      expect(String(error)).not.toContain(secret);
    }
  });
});

describe('legacy Vercel Blob Registry readiness reads', () => {
  it('reads both Registry readiness objects with their exact token and no cache', async () => {
    const mocks = operationMocks();
    const currentUploadedAt = new Date('2026-07-24T20:35:58.000Z');
    const indexUploadedAt = new Date('2026-07-24T20:35:57.000Z');
    mocks.get
      .mockResolvedValueOnce({
        ...successfulGet(),
        blob: {
          ...blobMetadata,
          pathname: registryCurrentPathname,
          contentType: 'application/json',
          cacheControl: 'no-store',
          uploadedAt: currentUploadedAt,
        },
      } as GetBlobResult)
      .mockResolvedValueOnce({
        ...successfulGet(),
        blob: { ...blobMetadata, uploadedAt: indexUploadedAt },
      } as GetBlobResult);
    const readiness = createLegacyVercelRegistryReadinessBlobPort(
      config,
      mocks.operations,
    );

    const current = await readiness.readCurrentPointerFresh();
    const index = await readiness.readPublicIndexFresh(pathname);

    expect(readiness.environment).toBe('preview');
    expect(mocks.get).toHaveBeenNthCalledWith(1, registryCurrentPathname, {
      access: 'private',
      token: 'private-token',
      useCache: false,
      headers: { 'accept-encoding': 'identity' },
      abortSignal: expect.any(AbortSignal),
    });
    expect(mocks.get).toHaveBeenNthCalledWith(2, pathname, {
      access: 'public',
      token: 'public-token',
      useCache: false,
      headers: { 'accept-encoding': 'identity' },
      abortSignal: expect.any(AbortSignal),
    });
    expect(current?.metadata).not.toHaveProperty('downloadUrl');
    expect(current?.metadata.cacheControl).toBe('no-store');
    expect(current?.metadata.uploadedAt).toEqual(currentUploadedAt);
    expect(index?.metadata).toHaveProperty(
      'downloadUrl',
      'https://blob.example/object?download=1',
    );
    expect(index?.metadata.uploadedAt).toEqual(indexUploadedAt);
    await current?.stream.cancel();
    await index?.stream.cancel();
  });

  it('fails closed on a malformed SDK response before mapping provider data', async () => {
    const mocks = operationMocks();
    const cancel = vi.fn<(reason?: unknown) => Promise<void>>(async () => undefined);
    mocks.get.mockImplementationOnce(async () => ({
      ...successfulGet(new ReadableStream<Uint8Array>({ cancel })),
      blob: { ...blobMetadata, size: -1 },
    }) as never);
    const readiness = createLegacyVercelRegistryReadinessBlobPort(config, mocks.operations);

    await expect(readiness.readPublicIndexFresh(pathname)).rejects.toMatchObject({
      code: 'WORKSHOP_BLOB_PROTOCOL_INVALID',
      boundary: 'provider',
    });
    expect(cancel).toHaveBeenCalledWith(expect.objectContaining({ boundary: 'provider' }));
  });

  it('forwards caller cancellation through a bounded SDK signal', async () => {
    const mocks = operationMocks();
    let forwardedSignal: AbortSignal | undefined;
    mocks.get.mockImplementationOnce((_pathname, options) => new Promise((_resolve, reject) => {
      forwardedSignal = options?.abortSignal;
      forwardedSignal?.addEventListener('abort', () => reject(forwardedSignal?.reason), {
        once: true,
      });
    }));
    const readiness = createLegacyVercelRegistryReadinessBlobPort(config, mocks.operations);
    const controller = new AbortController();
    const reason = new Error('caller cancelled');

    const result = readiness.readCurrentPointerFresh({ signal: controller.signal });
    controller.abort(reason);

    await expect(result).rejects.toBe(reason);
    expect(forwardedSignal).not.toBe(controller.signal);
    expect(forwardedSignal).toMatchObject({ aborted: true, reason });
  });

  it('aborts a stalled SDK operation at the fixed deadline', async () => {
    vi.useFakeTimers();
    try {
      const mocks = operationMocks();
      let forwardedSignal: AbortSignal | undefined;
      mocks.get.mockImplementationOnce((_pathname, options) => new Promise((_resolve, reject) => {
        forwardedSignal = options?.abortSignal;
        forwardedSignal?.addEventListener('abort', () => reject(forwardedSignal?.reason), {
          once: true,
        });
      }));
      const readiness = createLegacyVercelRegistryReadinessBlobPort(config, mocks.operations);

      const result = readiness.readCurrentPointerFresh();
      const rejection = expect(result).rejects.toBeInstanceOf(WorkshopBlobOperationTimeoutError);
      await vi.advanceTimersByTimeAsync(LEGACY_VERCEL_BLOB_OPERATION_TIMEOUT_MS);

      await rejection;
      expect(forwardedSignal).toMatchObject({
        aborted: true,
        reason: expect.any(WorkshopBlobOperationTimeoutError),
      });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not extend the provider deadline across a slow response body', async () => {
    vi.useFakeTimers();
    try {
      const mocks = operationMocks();
      const cancel = vi.fn<(reason?: unknown) => Promise<void>>(async () => undefined);
      let sourceController: ReadableStreamDefaultController<Uint8Array> | undefined;
      mocks.get.mockImplementationOnce(async () => successfulGet(
        new ReadableStream<Uint8Array>({
          start(controller) {
            sourceController = controller;
          },
          cancel,
        }),
      ));
      const readiness = createLegacyVercelRegistryReadinessBlobPort(config, mocks.operations);
      const blob = await readiness.readPublicIndexFresh(pathname);
      if (blob === null) throw new Error('Expected Blob content');
      if (!sourceController) throw new Error('Expected source stream controller');

      const reader = blob.stream.getReader();
      const first = reader.read();
      sourceController.enqueue(Uint8Array.from([1]));
      await expect(first).resolves.toEqual({ done: false, value: Uint8Array.from([1]) });

      const second = reader.read();
      let secondSettled = false;
      void second.then(
        () => { secondSettled = true; },
        () => { secondSettled = true; },
      );
      await vi.advanceTimersByTimeAsync(LEGACY_VERCEL_BLOB_OPERATION_TIMEOUT_MS + 1);
      expect(secondSettled).toBe(false);

      sourceController.enqueue(Uint8Array.from([2, 3]));
      sourceController.close();
      await expect(second).resolves.toEqual({
        done: false,
        value: Uint8Array.from([2, 3]),
      });
      await expect(reader.read()).resolves.toEqual({ done: true, value: undefined });
      expect(cancel).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('applies an independent body deadline after headers arrive', async () => {
    vi.useFakeTimers();
    try {
      const bodyTimeoutMs = 45_000;
      const mocks = operationMocks();
      const cancel = vi.fn<(reason?: unknown) => Promise<void>>(async () => undefined);
      mocks.get.mockImplementationOnce(async () => successfulGet(
        new ReadableStream<Uint8Array>({ cancel }),
      ));
      const readiness = createLegacyVercelRegistryReadinessBlobPort(config, mocks.operations);
      const blob = await readiness.readPublicIndexFresh(pathname, { bodyTimeoutMs });
      if (blob === null) throw new Error('Expected Blob content');

      const read = blob.stream.getReader().read();
      const rejection = expect(read).rejects.toBeInstanceOf(WorkshopBlobBodyTimeoutError);
      await vi.advanceTimersByTimeAsync(bodyTimeoutMs);

      await rejection;
      expect(cancel).toHaveBeenCalledWith(expect.objectContaining({
        code: 'WORKSHOP_BLOB_BODY_TIMEOUT',
        timeoutMs: bodyTimeoutMs,
      }));
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps forwarding caller cancellation after response headers arrive', async () => {
    const mocks = operationMocks();
    const cancel = vi.fn<(reason?: unknown) => Promise<void>>(async () => undefined);
    let providerSignal: AbortSignal | undefined;
    mocks.get.mockImplementationOnce((_pathname, options) => {
      providerSignal = options?.abortSignal;
      return Promise.resolve(successfulGet(new ReadableStream<Uint8Array>({ cancel })));
    });
    const readiness = createLegacyVercelRegistryReadinessBlobPort(config, mocks.operations);
    const controller = new AbortController();
    const reason = new Error('request disconnected');
    const blob = await readiness.readPublicIndexFresh(pathname, {
      signal: controller.signal,
      bodyTimeoutMs: 45_000,
    });
    if (blob === null) throw new Error('Expected Blob content');

    const read = blob.stream.getReader().read();
    controller.abort(reason);

    await expect(read).rejects.toBe(reason);
    expect(cancel).toHaveBeenCalledWith(reason);
    expect(providerSignal).toMatchObject({ aborted: false });
  });

  it.each([
    ['truncated', [Uint8Array.from([1, 2])]],
    ['oversized', [Uint8Array.from([1, 2]), Uint8Array.from([3, 4])]],
  ])('rejects a %s response body that disagrees with Blob metadata', async (
    _kind,
    chunks,
  ) => {
    const mocks = operationMocks();
    mocks.get.mockImplementationOnce(async () => successfulGet(
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(chunk);
          controller.close();
        },
      }),
    ));
    const readiness = createLegacyVercelRegistryReadinessBlobPort(config, mocks.operations);
    const blob = await readiness.readPublicIndexFresh(pathname);
    if (blob === null) throw new Error('Expected Blob content');

    await expect(new Response(blob.stream).arrayBuffer()).rejects.toBeInstanceOf(
      WorkshopBlobReadIntegrityError,
    );
  });
});
