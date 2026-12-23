import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import * as Effect from 'effect/Effect';

import { makeTestRunner } from '@daoyuan/effect-kit/testing';

import {
  handleWikiImageOptimization,
  type WikiImageOptimizationEnvironment,
} from './image-optimization';

const privateSource = [
  '/_daoyuan/image/characters/images/v1/',
  '%E6%9E%97%E8%8B%A5%E6%82%A0.image.0123456789.webp',
].join('');

const workshopPackageRecordId = '018f0000-0000-7000-8000-000000000002';
const workshopSha256 = 'ab'.repeat(32);

const sourceResponseHeaders = {
  'Content-Type': 'image/webp',
  'Content-Length': '2048',
  'Content-Encoding': 'identity',
} as const;

const commonSourceTelemetry = {
  sourceFirstByteDurationMs: expect.any(Number),
  sourceBodyBytes: 2,
  sourceContentLength: 2048,
  sourceContentEncoding: 'identity',
  sourceContentType: 'image/webp',
};

function imageRequest(options: Readonly<{
  source?: string;
  width?: string;
  quality?: string;
  method?: string;
}> = {}): Request {
  const url = new URL('/_next/image', 'https://wiki.example');
  url.searchParams.set('url', options.source ?? privateSource);
  if (options.width !== undefined) url.searchParams.set('w', options.width);
  url.searchParams.set('q', options.quality ?? '75');
  return new Request(url, { method: options.method });
}

function imageEnvironment() {
  const output = vi.fn(async (_options: Readonly<{
    format: 'image/webp';
    quality: 75;
    anim: false;
  }>) => ({
    response: () => new Response(new Uint8Array([0x52, 0x49, 0x46, 0x46]), {
      headers: {
        'Content-Type': 'image/webp',
        'Set-Cookie': 'unexpected=image',
      },
    }),
  }));
  const transform = vi.fn((_options: Readonly<{
    width: number;
    fit: 'scale-down';
  }>) => ({ output }));
  const input = vi.fn((_stream: ReadableStream<Uint8Array>) => ({ transform }));
  const environment = {
    DAOYUAN_ASSET_ORIGIN: 'https://assets.example',
    IMAGES: { input },
  } satisfies WikiImageOptimizationEnvironment;
  return {
    environment,
    input,
    output,
    transform,
  };
}

describe('Cloudflare Wiki image optimization', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fetches the fixed asset origin and returns a cached WebP transformation', async () => {
    const provider = imageEnvironment();
    const fetchMock = vi.fn(async (_request: Request) => new Response(
      new Uint8Array([0x52, 0x49, 0x46, 0x46]),
      { headers: { 'Content-Type': 'image/webp' } },
    ));
    vi.stubGlobal('fetch', fetchMock);

    const response = await handleWikiImageOptimization(
      imageRequest({ width: '750' }),
      provider.environment,
    );

    expect(fetchMock).toHaveBeenCalledOnce();
    const upstream = fetchMock.mock.calls[0]?.[0];
    expect(upstream?.url).toBe(
      'https://assets.example/characters/images/v1/'
      + '%E6%9E%97%E8%8B%A5%E6%82%A0.image.0123456789.webp',
    );
    expect(upstream?.redirect).toBe('manual');
    expect(upstream?.headers.get('Authorization')).toBeNull();
    expect(upstream?.headers.get('Cookie')).toBeNull();
    const imagesInput = provider.input.mock.calls[0]?.[0];
    expect(new Uint8Array(await new Response(imagesInput).arrayBuffer())).toEqual(
      new Uint8Array([0x52, 0x49, 0x46, 0x46]),
    );
    expect(provider.transform).toHaveBeenCalledWith({
      width: 750,
      fit: 'scale-down',
    });
    expect(provider.output).toHaveBeenCalledWith({
      format: 'image/webp',
      quality: 75,
      anim: false,
    });

    expect(response?.status).toBe(200);
    expect(response?.headers.get('Content-Type')).toBe('image/webp');
    expect(response?.headers.get('Cache-Control')).toBe(
      'public, max-age=31536000, immutable',
    );
    expect(response?.headers.get('Cloudflare-CDN-Cache-Control')).toBe(
      'public, s-maxage=31536000, immutable',
    );
    expect(response?.headers.get('Set-Cookie')).toBeNull();
    expect(response?.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(response?.headers.get('X-Daoyuan-Zone')).toBe('wiki');
  });

  it.each([
    ['release-keyed', `packages/${workshopPackageRecordId}/releases/1.0.0/assets/${workshopSha256}.webp`],
    ['package-shared', `packages/${workshopPackageRecordId}/assets/${workshopSha256}.webp`],
  ])('fetches a %s published Workshop image from the Workshop public origin', async (_layout, pathname) => {
    const provider = imageEnvironment();
    const fetchMock = vi.fn(async (_request: Request) => new Response(
      new Uint8Array([0x52, 0x49, 0x46, 0x46]),
      { headers: { 'Content-Type': 'image/webp' } },
    ));
    vi.stubGlobal('fetch', fetchMock);

    const response = await handleWikiImageOptimization(
      imageRequest({ source: `/_daoyuan/image/${pathname}`, width: '384' }),
      { ...provider.environment, DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: 'https://workshop-assets.example' },
    );

    expect(response?.status).toBe(200);
    expect(fetchMock.mock.calls.map(([request]) => request.url)).toEqual([`https://workshop-assets.example/${pathname}`]);
  });

  it.each([
    `packages/${workshopPackageRecordId}/assets/${workshopSha256}.png`,
    `packages/${workshopPackageRecordId}/assets/${workshopSha256}.og-512w-q88.jpg`,
    `packages/${workshopPackageRecordId}/drafts/${workshopSha256}.webp`,
    `packages/${workshopPackageRecordId}/drafts/private/assets/${workshopSha256}.webp`,
    `packages/${workshopPackageRecordId}/assets/extra/${workshopSha256}.webp`,
    `packages/${workshopPackageRecordId}/assets/${workshopSha256.toUpperCase()}.webp`,
    `packages/${workshopPackageRecordId.toUpperCase()}/assets/${workshopSha256}.webp`,
    `packages/018f0000-0000-6000-8000-000000000002/assets/${workshopSha256}.webp`,
  ])('rejects a near-miss Workshop image path before any fetch: %s', async (pathname) => {
    const provider = imageEnvironment();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const response = await handleWikiImageOptimization(
      imageRequest({ source: `/_daoyuan/image/${pathname}`, width: '384' }),
      { ...provider.environment, DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: 'https://workshop-assets.example' },
    );

    expect(response?.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(warnings).toHaveBeenCalledOnce();
    warnings.mockRestore();
  });

  it('records the failing image stage, asset and original exception while a missing source stays silent', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const provider = imageEnvironment();
    const source = () => new Response(new Uint8Array([1]), { headers: { 'Content-Type': 'image/webp' } });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })));
    expect((await handleWikiImageOptimization(imageRequest({ width: '750' }), provider.environment))?.status).toBe(404);
    expect(errors).not.toHaveBeenCalled();

    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 503 })));
    const unavailable = await handleWikiImageOptimization(imageRequest({ width: '750' }), provider.environment);
    expect(unavailable?.status).toBe(502);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { headers: { 'Content-Type': 'text/html' } })));
    expect((await handleWikiImageOptimization(imageRequest({ width: '750' }), provider.environment))?.status).toBe(502);
    vi.stubGlobal('fetch', vi.fn(async () => source()));
    provider.output.mockRejectedValueOnce(Object.assign(new Error('Image transformation rejected the source'), { code: 9412 }));
    expect((await handleWikiImageOptimization(imageRequest({ width: '750' }), provider.environment))?.status).toBe(502);

    const records = errors.mock.calls.map(([line]) => JSON.parse(String(line)) as { failureId: string });
    expect(unavailable?.headers.get('X-DaoYuan-Failure-Id')).toBe(records[0]?.failureId);
    const image = {
      assetPath: '/characters/images/v1/%E6%9E%97%E8%8B%A5%E6%82%A0.image.0123456789.webp',
      width: 750,
    };
    expect(records).toEqual([
      {
        event: 'wiki_image_failure', app: 'wiki', failureId: expect.any(String), operation: 'optimize_image',
        stage: 'source_response', ...image,
        providerStatus: 503, rejection: 'status', contentType: null, suppressedRecords: 0,
      },
      {
        event: 'wiki_image_failure', app: 'wiki', failureId: expect.any(String), operation: 'optimize_image',
        stage: 'source_response', ...image,
        providerStatus: 200, rejection: 'content_type', contentType: 'text/html', suppressedRecords: 0,
      },
      {
        event: 'wiki_image_failure', app: 'wiki', failureId: expect.any(String), operation: 'optimize_image',
        stage: 'wiki.image.transform', ...image, providerCode: 9412, errorType: 'Error',
        exception: {
          name: 'Error', message: 'Image transformation rejected the source', stack: expect.any(String),
          properties: { code: 9412 },
        },
        phase: 'wiki.image.transform', durationMs: expect.any(Number),
        invocation: expect.objectContaining({ isolateId: expect.any(String) }),
      },
    ]);
    errors.mockRestore();
  });

  it('records a missing asset origin as a configuration failure', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fetchSource = vi.fn();
    vi.stubGlobal('fetch', fetchSource);
    const provider = imageEnvironment();
    const request = () => handleWikiImageOptimization(
      imageRequest({ width: '750' }),
      { ...provider.environment, DAOYUAN_ASSET_ORIGIN: undefined },
    );
    const response = await request();
    expect(response?.status).toBe(503);
    expect(fetchSource).not.toHaveBeenCalled();
    const [record] = errors.mock.calls.map(([line]) => JSON.parse(String(line)) as { failureId: string });
    expect(record).toMatchObject({ event: 'wiki_image_failure', stage: 'config', width: 750, invalidVariables: ['DAOYUAN_ASSET_ORIGIN'] });
    expect(response?.headers.get('X-DaoYuan-Failure-Id')).toBe(record?.failureId);
    // Every image fails the same way, so the next answer names the same record.
    expect((await request())?.headers.get('X-DaoYuan-Failure-Id')).toBe(record?.failureId);
    expect(errors).toHaveBeenCalledOnce();
    errors.mockRestore();
  });

  it('records a source header stall without body telemetry', async () => {
    const test = makeTestRunner();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const provider = imageEnvironment();
    const fetchMock = vi.fn((request: Request) => new Promise<Response>((_resolve, reject) => {
      request.signal.addEventListener(
        'abort',
        () => reject(request.signal.reason),
        { once: true },
      );
    }));
    vi.stubGlobal('fetch', fetchMock);

    const pending = handleWikiImageOptimization(imageRequest({ width: '640' }), provider.environment, {
      runner: test.runner,
    });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await test.advance('10 seconds');
    const response = await pending;
    await test.dispose();

    expect(response?.status).toBe(502);
    expect(response?.headers.get('Cache-Control')).toBe('no-store');
    expect(provider.input).not.toHaveBeenCalled();
    const [record] = errors.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
    expect(record).toMatchObject({
      event: 'wiki_image_failure',
      operation: 'optimize_image',
      stage: 'wiki.image.source_fetch',
      phase: 'wiki.image.source_fetch',
      durationMs: 10_000,
      exception: expect.objectContaining({ name: 'TimeoutError' }),
    });
    expect(record).not.toHaveProperty('sourceBodyBytes');
    expect(record).not.toHaveProperty('sourceContentLength');
    errors.mockRestore();
  });

  it('records a connection lost before source headers apart from the source deadline', async () => {
    // #1090: a development Worker's public Workshop image fetch lost its
    // connection 5.02 s in, before any response. workerd raises this shape
    // when the peer accepts and then closes without answering.
    const test = makeTestRunner();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const provider = imageEnvironment();
    const fetchMock = vi.fn(() => new Promise<Response>((_resolve, reject) => {
      test.runner.runFork(Effect.sleep('5022 millis').pipe(Effect.andThen(Effect.sync(() => {
        reject(Object.assign(new Error('Network connection lost.'), { remote: true, retryable: true }));
      }))));
    }));
    vi.stubGlobal('fetch', fetchMock);
    const pathname = `packages/${workshopPackageRecordId}/releases/1.0.0/assets/${workshopSha256}.webp`;

    const pending = handleWikiImageOptimization(
      imageRequest({ source: `/_daoyuan/image/${pathname}`, width: '384' }),
      { ...provider.environment, DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: 'https://workshop-assets.example' },
      { runner: test.runner },
    );
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    await test.advance('5022 millis');
    const response = await pending;
    await test.dispose();

    expect(response?.status).toBe(502);
    expect(response?.headers.get('Cache-Control')).toBe('no-store');
    expect(provider.input).not.toHaveBeenCalled();
    const [record] = errors.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
    expect(record).toMatchObject({
      event: 'wiki_image_failure',
      stage: 'wiki.image.source_fetch',
      assetPath: `/${pathname}`,
      phase: 'wiki.image.source_fetch',
      durationMs: 5_022,
      remote: true,
      retryable: true,
      exception: expect.objectContaining({ name: 'Error', message: 'Network connection lost.' }),
    });
    // Not the 10 s deadline, and nothing about a body that never arrived.
    expect(JSON.stringify(record)).not.toContain('TimeoutError');
    expect(record).not.toHaveProperty('sourceFetchDurationMs');
    expect(record).not.toHaveProperty('sourceBodyBytes');
    errors.mockRestore();
  });

  it('fails a stalled source body at its deadline before Images reads it', async () => {
    const test = makeTestRunner();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const provider = imageEnvironment();
    let sendHeaders!: () => void;
    let bodyRequested!: () => void;
    const bodyRead = new Promise<void>((resolve) => { bodyRequested = resolve; });
    // The source sends its headers and part of the body, then stalls until the request is aborted.
    const fetchMock = vi.fn((request: Request) => new Promise<Response>((resolve) => {
      const response = new Response(new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([0x52, 0x49]));
          request.signal.addEventListener('abort', () => controller.error(request.signal.reason));
        },
        pull() {
          // The pipeline read the first part and waits for the rest.
          bodyRequested();
          return new Promise<void>(() => undefined);
        },
      }), {
        headers: {
          ...sourceResponseHeaders,
          'CF-Cache-Status': 'MISS',
          Age: '37',
          'CF-Ray': 'a51a7e91fa217d4e-GRU',
          Authorization: 'Bearer source-secret',
          'Set-Cookie': 'private=source-secret',
        },
      });
      sendHeaders = () => resolve(response);
    }));
    vi.stubGlobal('fetch', fetchMock);

    const pending = handleWikiImageOptimization(imageRequest({ width: '640' }), provider.environment, {
      runner: test.runner,
    });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await test.advance('6 seconds');
    sendHeaders();
    await bodyRead;
    await test.advance('4 seconds');
    const response = await pending;
    await test.dispose();

    expect(response?.status).toBe(502);
    expect(response?.headers.get('Cache-Control')).toBe('no-store');
    expect(response?.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
    expect(provider.input).not.toHaveBeenCalled();
    const [record] = errors.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
    expect(record).toMatchObject({
      event: 'wiki_image_failure',
      stage: 'wiki.image.source_body',
      phase: 'wiki.image.source_body',
      durationMs: 4_000,
      ...commonSourceTelemetry,
      sourceFetchDurationMs: 6_000,
      sourceCacheStatus: 'MISS',
      sourceAge: 37,
      sourceColo: 'GRU',
      exception: expect.objectContaining({ name: 'TimeoutError' }),
    });
    expect(JSON.stringify(record)).not.toContain('source-secret');
    errors.mockRestore();
  });

  it('records partial source body bytes when the stream fails before completion', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const provider = imageEnvironment();
    let pulls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      pull(controller) {
        if (pulls++ === 0) {
          controller.enqueue(new Uint8Array([0x52, 0x49]));
          return;
        }
        controller.error(Object.assign(new Error('Network connection lost.'), { retryable: true }));
      },
    }), {
      headers: {
        ...sourceResponseHeaders,
        'CF-Cache-Status': 'X'.repeat(33),
        Age: '99999999999999999999999',
        'CF-Ray': 'a501b0758faf2a60-IAD',
      },
    })));

    const response = await handleWikiImageOptimization(
      imageRequest({ width: '640' }),
      provider.environment,
    );

    expect(response?.status).toBe(502);
    expect(response?.headers.get('Cache-Control')).toBe('no-store');
    expect(provider.input).not.toHaveBeenCalled();
    const [record] = errors.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
    expect(record).toMatchObject({
      event: 'wiki_image_failure',
      stage: 'wiki.image.source_body',
      phase: 'wiki.image.source_body',
      durationMs: expect.any(Number),
      ...commonSourceTelemetry,
      sourceFetchDurationMs: expect.any(Number),
      sourceCacheStatus: null,
      sourceAge: null,
      sourceColo: 'IAD',
      retryable: true,
      exception: expect.objectContaining({ name: 'Error', message: 'Network connection lost.' }),
    });
    errors.mockRestore();
  });

  it('rejects oversized sources without buffering them into Images', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const provider = imageEnvironment();
    const cancel = vi.fn();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(1024 * 1024));
      },
      cancel,
    }), { headers: { 'Content-Type': 'image/webp' } })));

    const response = await handleWikiImageOptimization(imageRequest({ width: '640' }), provider.environment);

    expect(response?.status).toBe(502);
    expect(response?.headers.get('Cache-Control')).toBe('no-store');
    expect(provider.input).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalled();
    expect(errors.mock.calls.map(([line]) => JSON.parse(String(line)) as unknown)).toEqual([
      expect.objectContaining({ stage: 'wiki.image.source_body', phase: 'wiki.image.source_body' }),
    ]);
    errors.mockRestore();
  });

  it('delegates unrelated image requests to vinext without becoming a remote proxy', async () => {
    const provider = imageEnvironment();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(handleWikiImageOptimization(
      imageRequest({ source: 'https://untrusted.example/image.webp', width: '640' }),
      provider.environment,
    )).resolves.toBeUndefined();
    await expect(handleWikiImageOptimization(
      new Request('https://wiki.example/favicon.png'),
      provider.environment,
    )).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fails closed for malformed private paths, parameters, and methods', async () => {
    const provider = imageEnvironment();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const published = imageRequest({ width: '640' }).url;

    const requests = [
      [imageRequest(), 'parameters'],
      [imageRequest({ source: '/_daoyuan/image/characters/images/v1/%2e%2e', width: '640' }), 'source'],
      [imageRequest({ width: '0' }), 'width'],
      [imageRequest({ width: '641' }), 'width'],
      [imageRequest({ width: '640', quality: '80' }), 'quality'],
      // What a client that copies the markup without decoding it asks for.
      [new Request(published.replaceAll('&', '&amp;')), 'parameters'],
      [new Request(`${published}&w=640`), 'parameters'],
      [new Request(published.replaceAll('%2F', '/')), 'encoding'],
      [new Request(`https://wiki.example/_next/image?q=75&w=640&url=${encodeURIComponent(privateSource)}`), 'encoding'],
    ] as const;
    for (const [request, reason] of requests) {
      const response = await handleWikiImageOptimization(request, provider.environment);
      expect(response?.status).toBe(400);
      expect(response?.headers.get('Cache-Control')).toBe('no-store');
      expect(response?.headers.get('X-Daoyuan-Zone')).toBe('wiki');
      // The whole record: which part differed, and nothing the request said.
      expect(JSON.parse(String(warnings.mock.lastCall?.[0]))).toEqual({
        app: 'wiki', event: 'wiki_image_rejected', failureId: expect.any(String), operation: 'optimize_image', reason,
      });
    }
    warnings.mockRestore();

    const methodResponse = await handleWikiImageOptimization(
      imageRequest({ width: '640', method: 'POST' }),
      provider.environment,
    );
    expect(methodResponse?.status).toBe(405);
    expect(methodResponse?.headers.get('Allow')).toBe('GET');
    expect(methodResponse?.headers.get('X-Daoyuan-Zone')).toBe('wiki');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
