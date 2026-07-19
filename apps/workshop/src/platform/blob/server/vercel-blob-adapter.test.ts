import { createHmac } from 'node:crypto';

import { describe, expect, it, jest } from '@jest/globals';
import {
  BlobNotFoundError,
  type GetBlobResult,
  type HeadBlobResult,
  type PutBlobResult,
} from '@vercel/blob';
import { getPayloadFromClientToken } from '@vercel/blob/client';

import { buildQuarantineBlobPathname } from '../pathnames';
import { WorkshopBlobReadIntegrityError } from '../bounded-read';
import type { WorkshopClientUploadRequest } from '../port';
import {
  createVercelBlobPlatform,
  type VercelBlobOperations,
  WORKSHOP_BLOB_OPERATION_TIMEOUT_MS,
  WorkshopBlobBodyTimeoutError,
  WorkshopBlobOperationTimeoutError,
  WorkshopBlobProtocolError,
} from './vercel-blob-adapter';

const config = {
  environment: 'preview' as const,
  publicToken: 'public-token',
  privateToken: 'private-token',
};
const pathname = buildQuarantineBlobPathname({
  uploadIntentId: '019b1022-8a8e-7a86-96e8-3d458ac37f04',
});
const completedNoop: NonNullable<WorkshopClientUploadRequest['completed']> = async () => undefined;

const writeResult: PutBlobResult = {
  pathname,
  url: 'https://blob.example/object',
  downloadUrl: 'https://blob.example/object?download=1',
  contentType: 'image/webp',
  contentDisposition: 'inline',
  etag: 'etag',
};

const headResult: HeadBlobResult = {
  ...writeResult,
  cacheControl: 'public, max-age=60',
  size: 3,
  uploadedAt: new Date(0),
};

function successfulGet(): GetBlobResult {
  return {
    statusCode: 200,
    stream: new ReadableStream({
      start(controller) {
        controller.enqueue(Uint8Array.from([1, 2, 3]));
        controller.close();
      },
    }),
    headers: new Headers(),
    blob: {
      ...headResult,
      size: 3,
    },
  } as GetBlobResult;
}

function operationMocks(): {
  operations: VercelBlobOperations;
  get: jest.MockedFunction<VercelBlobOperations['get']>;
  head: jest.MockedFunction<VercelBlobOperations['head']>;
  put: jest.MockedFunction<VercelBlobOperations['put']>;
  del: jest.MockedFunction<VercelBlobOperations['del']>;
  handleUpload: jest.MockedFunction<VercelBlobOperations['handleUpload']>;
} {
  const get = jest.fn<VercelBlobOperations['get']>().mockImplementation(async () => successfulGet());
  const head = jest.fn<VercelBlobOperations['head']>().mockResolvedValue(headResult);
  const put = jest.fn<VercelBlobOperations['put']>().mockResolvedValue(writeResult);
  const del = jest.fn<VercelBlobOperations['del']>().mockResolvedValue();
  const handleUpload = jest.fn<VercelBlobOperations['handleUpload']>().mockResolvedValue({
    type: 'blob.generate-client-token',
    clientToken: 'client-token',
  });
  return {
    operations: { get, head, put, del, handleUpload },
    get,
    head,
    put,
    del,
    handleUpload,
  };
}

describe('Vercel Blob adapter', () => {
  it('binds public/private tokens, access, and cache policy at construction', async () => {
    const mocks = operationMocks();
    const platform = createVercelBlobPlatform(config, mocks.operations);

    const publicRead = await platform.publicStore.get(pathname);
    const privateRead = await platform.privateStore.get(pathname);

    expect(mocks.get).toHaveBeenNthCalledWith(1, pathname, {
      access: 'public',
      token: 'public-token',
      useCache: true,
      abortSignal: expect.any(AbortSignal),
    });
    expect(mocks.get).toHaveBeenNthCalledWith(2, pathname, {
      access: 'private',
      token: 'private-token',
      useCache: false,
      abortSignal: expect.any(AbortSignal),
    });
    expect(platform).toMatchObject({
      environment: 'preview',
      publicStore: { access: 'public' },
      privateStore: { access: 'private' },
    });
    expect(publicRead?.metadata).toHaveProperty(
      'downloadUrl',
      'https://blob.example/object?download=1',
    );
    expect(privateRead?.metadata).toHaveProperty('url', 'https://blob.example/object');
    expect(privateRead?.metadata).not.toHaveProperty('downloadUrl');
    await publicRead?.stream.cancel();
    await privateRead?.stream.cancel();
  });

  it('makes every server write deterministic and non-overwriting', async () => {
    const mocks = operationMocks();
    const platform = createVercelBlobPlatform(config, mocks.operations);
    const body = Buffer.from([1, 2, 3]);

    const privateWrite = await platform.privateStore.put({
      pathname,
      body,
      contentType: 'image/webp',
      cacheControlMaxAge: 60,
      maximumSizeInBytes: 8 * 1024 * 1024,
    });
    expect(privateWrite).toMatchObject({ etag: 'etag', pathname });
    expect(privateWrite).toHaveProperty('url', 'https://blob.example/object');
    expect(privateWrite).not.toHaveProperty('downloadUrl');

    expect(mocks.put).toHaveBeenCalledWith(pathname, body, {
      access: 'private',
      token: 'private-token',
      addRandomSuffix: false,
      allowOverwrite: false,
      cacheControlMaxAge: 60,
      contentType: 'image/webp',
      maximumSizeInBytes: 8 * 1024 * 1024,
      abortSignal: expect.any(AbortSignal),
    });
  });

  it('passes explicit store credentials to metadata and delete operations', async () => {
    const mocks = operationMocks();
    const platform = createVercelBlobPlatform(config, mocks.operations);

    const metadata = await platform.privateStore.head(pathname);
    await platform.privateStore.delete(pathname, { ifMatch: 'etag' });

    expect(metadata).toMatchObject({
      size: 3,
      url: 'https://blob.example/object',
    });
    expect(metadata).not.toHaveProperty('downloadUrl');
    expect(mocks.head).toHaveBeenCalledWith(pathname, {
      token: 'private-token',
      abortSignal: expect.any(AbortSignal),
    });
    expect(mocks.del).toHaveBeenCalledWith(pathname, {
      token: 'private-token',
      abortSignal: expect.any(AbortSignal),
      ifMatch: 'etag',
    });
  });

  it('maps a not-found metadata response without hiding other provider failures', async () => {
    const mocks = operationMocks();
    mocks.head.mockRejectedValueOnce(new BlobNotFoundError());
    const platform = createVercelBlobPlatform(config, mocks.operations);

    await expect(platform.privateStore.head(pathname)).resolves.toBeNull();

    const unavailable = new Error('unavailable');
    mocks.head.mockRejectedValueOnce(unavailable);
    await expect(platform.privateStore.head(pathname)).rejects.toBe(unavailable);
  });

  it('fails closed on malformed SDK responses before mapping provider data', async () => {
    const mocks = operationMocks();
    const platform = createVercelBlobPlatform(config, mocks.operations);

    mocks.head.mockImplementationOnce(async () => ({ ...headResult, size: -1 }));
    await expect(platform.privateStore.head(pathname)).rejects.toMatchObject({
      code: 'WORKSHOP_BLOB_PROTOCOL_INVALID',
      boundary: 'provider',
    });

    const cancel = jest.fn<(reason?: unknown) => Promise<void>>(async () => undefined);
    mocks.get.mockImplementationOnce(async () => ({
      ...successfulGet(),
      stream: new ReadableStream<Uint8Array>({ cancel }),
      blob: { ...headResult, size: -1 },
    }) as never);
    await expect(platform.privateStore.get(pathname)).rejects.toMatchObject({
      code: 'WORKSHOP_BLOB_PROTOCOL_INVALID',
      boundary: 'provider',
    });
    expect(cancel).toHaveBeenCalledWith(expect.objectContaining({ boundary: 'provider' }));

    mocks.put.mockImplementationOnce(async () => ({ ...writeResult, etag: '' }));
    await expect(platform.privateStore.put({
      pathname,
      body: Buffer.from([1]),
      contentType: 'image/webp',
      cacheControlMaxAge: 60,
      maximumSizeInBytes: 1,
    })).rejects.toMatchObject({
      code: 'WORKSHOP_BLOB_PROTOCOL_INVALID',
      boundary: 'provider',
    });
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
    const platform = createVercelBlobPlatform(config, mocks.operations);
    const controller = new AbortController();
    const reason = new Error('caller cancelled');

    const result = platform.privateStore.get(pathname, { signal: controller.signal });
    controller.abort(reason);

    await expect(result).rejects.toBe(reason);
    expect(forwardedSignal).not.toBe(controller.signal);
    expect(forwardedSignal).toMatchObject({ aborted: true, reason });
  });

  it('aborts a stalled SDK operation at the fixed platform deadline', async () => {
    jest.useFakeTimers();
    try {
      const mocks = operationMocks();
      let forwardedSignal: AbortSignal | undefined;
      mocks.get.mockImplementationOnce((_pathname, options) => new Promise((_resolve, reject) => {
        forwardedSignal = options?.abortSignal;
        forwardedSignal?.addEventListener('abort', () => reject(forwardedSignal?.reason), {
          once: true,
        });
      }));
      const platform = createVercelBlobPlatform(config, mocks.operations);

      const result = platform.privateStore.get(pathname);
      const rejection = expect(result).rejects.toBeInstanceOf(WorkshopBlobOperationTimeoutError);
      await jest.advanceTimersByTimeAsync(WORKSHOP_BLOB_OPERATION_TIMEOUT_MS);

      await rejection;
      expect(forwardedSignal).toMatchObject({
        aborted: true,
        reason: expect.any(WorkshopBlobOperationTimeoutError),
      });
      expect(WORKSHOP_BLOB_OPERATION_TIMEOUT_MS).toBeLessThan(2 * 60 * 1_000);
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not extend the provider deadline across a slow response body', async () => {
    jest.useFakeTimers();
    try {
      const mocks = operationMocks();
      const cancel = jest.fn<(reason?: unknown) => Promise<void>>(async () => undefined);
      let sourceController: ReadableStreamDefaultController<Uint8Array> | undefined;
      mocks.get.mockImplementationOnce(() => {
        const result = successfulGet();
        if (result.statusCode !== 200) throw new Error('Expected a readable Blob result');
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            sourceController = controller;
          },
          cancel,
        });
        return Promise.resolve({ ...result, stream });
      });
      const platform = createVercelBlobPlatform(config, mocks.operations);
      const blob = await platform.privateStore.get(pathname);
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
      await jest.advanceTimersByTimeAsync(WORKSHOP_BLOB_OPERATION_TIMEOUT_MS + 1);
      expect(secondSettled).toBe(false);

      sourceController.enqueue(Uint8Array.from([2, 3]));
      sourceController.close();
      await expect(second).resolves.toEqual({
        done: false,
        value: Uint8Array.from([2, 3]),
      });
      await expect(reader.read()).resolves.toEqual({ done: true, value: undefined });
      expect(cancel).not.toHaveBeenCalled();
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('applies an independent server-side body deadline after headers arrive', async () => {
    jest.useFakeTimers();
    try {
      const bodyTimeoutMs = 45_000;
      const mocks = operationMocks();
      const cancel = jest.fn<(reason?: unknown) => Promise<void>>(async () => undefined);
      mocks.get.mockImplementationOnce(async () => {
        const result = successfulGet();
        if (result.statusCode !== 200) throw new Error('Expected a readable Blob result');
        return {
          ...result,
          stream: new ReadableStream<Uint8Array>({ cancel }),
        };
      });
      const platform = createVercelBlobPlatform(config, mocks.operations);
      const blob = await platform.privateStore.get(pathname, { bodyTimeoutMs });
      if (blob === null) throw new Error('Expected Blob content');

      const read = blob.stream.getReader().read();
      const rejection = expect(read).rejects.toBeInstanceOf(WorkshopBlobBodyTimeoutError);
      await jest.advanceTimersByTimeAsync(bodyTimeoutMs);

      await rejection;
      expect(cancel).toHaveBeenCalledWith(expect.objectContaining({
        code: 'WORKSHOP_BLOB_BODY_TIMEOUT',
        timeoutMs: bodyTimeoutMs,
      }));
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps forwarding caller cancellation after response headers arrive', async () => {
    const mocks = operationMocks();
    const cancel = jest.fn<(reason?: unknown) => Promise<void>>(async () => undefined);
    let providerSignal: AbortSignal | undefined;
    mocks.get.mockImplementationOnce((_pathname, options) => {
      providerSignal = options?.abortSignal;
      const result = successfulGet();
      if (result.statusCode !== 200) throw new Error('Expected a readable Blob result');
      return Promise.resolve({
        ...result,
        stream: new ReadableStream<Uint8Array>({ cancel }),
      });
    });
    const platform = createVercelBlobPlatform(config, mocks.operations);
    const controller = new AbortController();
    const reason = new Error('request disconnected');
    const blob = await platform.privateStore.get(pathname, {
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
    mocks.get.mockImplementationOnce(async () => {
      const result = successfulGet();
      if (result.statusCode !== 200) throw new Error('Expected a readable Blob result');
      return {
        ...result,
        stream: new ReadableStream<Uint8Array>({
          start(controller) {
            for (const chunk of chunks) controller.enqueue(chunk);
            controller.close();
          },
        }),
      };
    });
    const platform = createVercelBlobPlatform(config, mocks.operations);
    const blob = await platform.privateStore.get(pathname);
    if (blob === null) throw new Error('Expected Blob content');

    await expect(new Response(blob.stream).arrayBuffer()).rejects.toBeInstanceOf(
      WorkshopBlobReadIntegrityError,
    );
  });

  it('forces direct-upload tokens to the private store and exact non-overwriting path', async () => {
    const mocks = operationMocks();
    const validUntil = Date.now() + 10 * 60 * 1_000;
    mocks.handleUpload.mockImplementationOnce(async (options) => {
      const policy = await options.onBeforeGenerateToken(pathname, 'payload', false);
      expect(options.token).toBe('private-token');
      expect(policy).toEqual({
        allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
        maximumSizeInBytes: 10 * 1024 * 1024,
        validUntil,
        tokenPayload: 'signed-intent',
        callbackUrl: 'https://example.test/workshop/api/assets/upload',
        addRandomSuffix: false,
        allowOverwrite: false,
      });
      return { type: 'blob.generate-client-token', clientToken: 'client-token' };
    });
    const authorize = jest.fn<WorkshopClientUploadRequest['authorize']>(async () => ({
      pathname,
      allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
      maximumSizeInBytes: 10 * 1024 * 1024,
      validUntil,
      tokenPayload: 'signed-intent',
      callbackUrl: 'https://example.test/workshop/api/assets/upload',
    }));
    const platform = createVercelBlobPlatform(config, mocks.operations);

    await expect(platform.privateStore.handleUpload({
      request: new Request('https://example.test/workshop/api/assets/upload', { method: 'POST' }),
      body: {
        type: 'blob.generate-client-token',
        payload: { pathname, clientPayload: 'payload', multipart: false },
      },
      authorize,
      completed: completedNoop,
    })).resolves.toEqual({
      type: 'blob.generate-client-token',
      clientToken: 'client-token',
    });
    expect(authorize).toHaveBeenCalledWith(
      pathname,
      'payload',
      false,
      { signal: expect.any(AbortSignal) },
    );
  });

  it('maps upload completion without exposing provider-specific result types', async () => {
    const mocks = operationMocks();
    mocks.handleUpload.mockImplementationOnce(async (options) => {
      await options.onUploadCompleted?.({
        blob: writeResult,
        tokenPayload: 'intent-envelope',
      });
      return { type: 'blob.upload-completed', response: 'ok' };
    });
    const completed = jest.fn<NonNullable<WorkshopClientUploadRequest['completed']>>(
      async () => undefined,
    );
    const platform = createVercelBlobPlatform(config, mocks.operations);

    await platform.privateStore.handleUpload({
      request: new Request('https://example.test/workshop/api/assets/upload', { method: 'POST' }),
      body: {
        type: 'blob.upload-completed',
        payload: { blob: writeResult, tokenPayload: 'intent-envelope' },
      },
      authorize: async () => {
        throw new Error('not reached');
      },
      completed,
    });

    expect(completed).toHaveBeenCalledWith(
      {
        blob: expect.objectContaining({
          pathname,
          etag: 'etag',
          url: 'https://blob.example/object',
        }),
        tokenPayload: 'intent-envelope',
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(completed.mock.calls[0]?.[0].blob).not.toHaveProperty('downloadUrl');
  });

  it('preserves provider JSON key order for real SDK callback HMAC verification', async () => {
    const privateToken = 'vercel_blob_rw_privatestore_privatesecret';
    const providerOrderedBody = {
      type: 'blob.upload-completed' as const,
      payload: {
        blob: {
          url: 'https://blob.example/provider-object',
          downloadUrl: 'https://blob.example/provider-object?download=1',
          pathname,
          contentType: 'image/webp',
          contentDisposition: 'inline',
          etag: 'provider-etag',
        },
        tokenPayload: 'server-owned-provider-intent',
      },
    };
    const signature = createHmac('sha256', privateToken)
      .update(JSON.stringify(providerOrderedBody))
      .digest('hex');
    const completed = jest.fn<NonNullable<WorkshopClientUploadRequest['completed']>>(
      async () => undefined,
    );
    const authorize = jest.fn<WorkshopClientUploadRequest['authorize']>();
    const platform = createVercelBlobPlatform({
      environment: 'preview',
      publicToken: 'vercel_blob_rw_publicstore_publicsecret',
      privateToken,
    });

    await expect(platform.privateStore.handleUpload({
      request: new Request('https://example.test/workshop/api/assets/upload', {
        method: 'POST',
        headers: { 'x-vercel-signature': signature },
      }),
      body: providerOrderedBody,
      authorize,
      completed,
    })).resolves.toEqual({ type: 'blob.upload-completed', response: 'ok' });

    expect(authorize).not.toHaveBeenCalled();
    expect(completed).toHaveBeenCalledWith(
      {
        blob: {
          pathname,
          url: 'https://blob.example/provider-object',
          contentType: 'image/webp',
          contentDisposition: 'inline',
          etag: 'provider-etag',
        },
        tokenPayload: 'server-owned-provider-intent',
      },
      { signal: expect.any(AbortSignal) },
    );
  });

  it('rejects malformed vendor events before invoking the SDK or authorization', async () => {
    const mocks = operationMocks();
    const authorize = jest.fn<WorkshopClientUploadRequest['authorize']>();
    const platform = createVercelBlobPlatform(config, mocks.operations);

    await expect(platform.privateStore.handleUpload({
      request: new Request('https://example.test/workshop/api/assets/upload', { method: 'POST' }),
      body: {
        type: 'blob.generate-client-token',
        payload: { pathname, clientPayload: null, multipart: 'false' },
      },
      authorize,
      completed: completedNoop,
    })).rejects.toEqual(expect.objectContaining({
      code: 'WORKSHOP_BLOB_PROTOCOL_INVALID',
      boundary: 'request',
    }));
    expect(authorize).not.toHaveBeenCalled();
    expect(mocks.handleUpload).not.toHaveBeenCalled();
  });

  it('requires a non-empty server-owned completion payload in every authorization policy', async () => {
    const mocks = operationMocks();
    mocks.handleUpload.mockImplementationOnce(async (options) => {
      await options.onBeforeGenerateToken(pathname, null, false);
      throw new Error('Expected policy rejection');
    });
    const platform = createVercelBlobPlatform(config, mocks.operations);

    await expect(platform.privateStore.handleUpload({
      request: new Request('https://example.test/workshop/api/assets/upload', { method: 'POST' }),
      body: {
        type: 'blob.generate-client-token',
        payload: { pathname, clientPayload: null, multipart: false },
      },
      authorize: async () => ({
        pathname,
        allowedContentTypes: ['image/webp'],
        maximumSizeInBytes: 10,
        validUntil: Date.now() + 60_000,
      } as never),
      completed: completedNoop,
    })).rejects.toBeInstanceOf(WorkshopBlobProtocolError);
  });

  it('bounds stalled direct-upload authorization callbacks', async () => {
    jest.useFakeTimers();
    try {
      const mocks = operationMocks();
      mocks.handleUpload.mockImplementationOnce(async (options) => {
        await options.onBeforeGenerateToken(pathname, null, false);
        return { type: 'blob.generate-client-token', clientToken: 'not-reached' };
      });
      const platform = createVercelBlobPlatform(config, mocks.operations);
      let callbackSignal: AbortSignal | undefined;

      const result = platform.privateStore.handleUpload({
        request: new Request('https://example.test/workshop/api/assets/upload', { method: 'POST' }),
        body: {
          type: 'blob.generate-client-token',
          payload: { pathname, clientPayload: null, multipart: false },
        },
        authorize: async (_pathname, _payload, _multipart, context) => {
          callbackSignal = context?.signal;
          return new Promise<never>(() => undefined);
        },
        completed: completedNoop,
      });
      const rejection = expect(result).rejects.toBeInstanceOf(WorkshopBlobOperationTimeoutError);
      await jest.advanceTimersByTimeAsync(WORKSHOP_BLOB_OPERATION_TIMEOUT_MS);

      await rejection;
      expect(callbackSignal).toMatchObject({
        aborted: true,
        reason: expect.any(WorkshopBlobOperationTimeoutError),
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not start a late provider completion callback after the deadline', async () => {
    jest.useFakeTimers();
    try {
      const mocks = operationMocks();
      mocks.handleUpload.mockImplementationOnce((options) => new Promise((resolve, reject) => {
        setTimeout(() => {
          options.onUploadCompleted?.({
            blob: writeResult,
            tokenPayload: 'late-provider-intent',
          }).then(
            () => resolve({ type: 'blob.upload-completed', response: 'ok' }),
            reject,
          );
        }, WORKSHOP_BLOB_OPERATION_TIMEOUT_MS + 1);
      }));
      const completed = jest.fn<NonNullable<WorkshopClientUploadRequest['completed']>>(
        async () => undefined,
      );
      const platform = createVercelBlobPlatform(config, mocks.operations);

      const result = platform.privateStore.handleUpload({
        request: new Request('https://example.test/workshop/api/assets/upload', { method: 'POST' }),
        body: {
          type: 'blob.upload-completed',
          payload: { blob: writeResult, tokenPayload: 'late-provider-intent' },
        },
        authorize: async () => {
          throw new Error('not reached');
        },
        completed,
      });
      const rejection = expect(result).rejects.toBeInstanceOf(WorkshopBlobOperationTimeoutError);
      await jest.advanceTimersByTimeAsync(WORKSHOP_BLOB_OPERATION_TIMEOUT_MS);
      await rejection;
      await jest.advanceTimersByTimeAsync(1);

      expect(completed).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('refuses to sign a client pathname that differs from the server-owned policy', async () => {
    const mocks = operationMocks();
    mocks.handleUpload.mockImplementationOnce(async (options) => {
      await options.onBeforeGenerateToken('quarantine/client-selected/source', null, false);
      throw new Error('Expected pathname rejection');
    });
    const platform = createVercelBlobPlatform(config, mocks.operations);

    await expect(platform.privateStore.handleUpload({
      request: new Request('https://example.test/workshop/api/assets/upload', { method: 'POST' }),
      body: {
        type: 'blob.generate-client-token',
        payload: {
          pathname: 'quarantine/client-selected/source',
          clientPayload: null,
          multipart: false,
        },
      },
      authorize: async () => ({
        pathname,
        allowedContentTypes: ['image/jpeg'],
        maximumSizeInBytes: 10,
        validUntil: Date.now() + 60_000,
        tokenPayload: 'server-owned-intent',
      }),
      completed: completedNoop,
    })).rejects.toEqual(expect.objectContaining({
      code: 'WORKSHOP_BLOB_PROTOCOL_INVALID',
      boundary: 'policy',
    }));
  });

  it('encodes the exact path and restrictions with the real Blob token helper', async () => {
    const validUntil = Date.now() + 10 * 60 * 1_000;
    const platform = createVercelBlobPlatform({
      environment: 'preview',
      publicToken: 'vercel_blob_rw_publicstore_publicsecret',
      privateToken: 'vercel_blob_rw_privatestore_privatesecret',
    });

    const result = await platform.privateStore.handleUpload({
      request: new Request('https://example.test/workshop/api/assets/upload', { method: 'POST' }),
      body: {
        type: 'blob.generate-client-token',
        payload: { pathname, clientPayload: 'untrusted-client-value', multipart: false },
      },
      authorize: async () => ({
        pathname,
        allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
        maximumSizeInBytes: 10 * 1024 * 1024,
        validUntil,
        tokenPayload: 'server-owned-intent',
        callbackUrl: 'https://example.test/workshop/api/assets/upload',
      }),
      completed: completedNoop,
    });

    expect(result.type).toBe('blob.generate-client-token');
    if (result.type !== 'blob.generate-client-token') throw new Error('Unexpected event result');
    const payload = getPayloadFromClientToken(result.clientToken);
    expect(payload).toEqual(expect.objectContaining({
      pathname,
      allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
      maximumSizeInBytes: 10 * 1024 * 1024,
      validUntil,
      addRandomSuffix: false,
      allowOverwrite: false,
      onUploadCompleted: expect.objectContaining({
        callbackUrl: 'https://example.test/workshop/api/assets/upload',
        tokenPayload: 'server-owned-intent',
      }),
    }));
    expect(JSON.stringify(payload)).not.toContain('untrusted-client-value');
  });
});
