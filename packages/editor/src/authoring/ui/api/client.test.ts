import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeTestRunner } from '@daoyuan/effect-kit/testing';

import {
  getBasicSection,
  saveBasicSection,
} from './basic';
import { createWorkshopPackage } from './create-package';
import { uploadAndAttachImage } from './image-upload';
import { createNextVersionDraft } from './packages';
import { saveReadmeSection } from './readme';
import { FAILURE_ID_HEADER, LEGACY_WORKSHOP_FAILURE_ID_HEADER } from '@daoyuan/monitoring/failure-reference';
import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';
import { setWorkshopClientRemoteReporter } from '@daoyuan/workshop-observability/browser-reporter';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { submitDraft } from './release';
import { messages } from '../messages';
import {
  presentWorkshopAuthoringFailure,
  WorkshopAuthoringApiError,
} from './request';
import {
  DraftMutationCoordinator,
  DraftMutationRequestError,
  DraftRevisionConflictError,
} from '../state/draft-mutation-coordinator';

const draftId = '01890d57-02d8-7cc1-98a1-123456789a01';
const failureId = '01890d57-02d8-7cc1-98a1-123456789aff';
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
});

describe('Workshop authoring failure presentation', () => {
  it('uses safe shared copy for server and uncertain mutation failures', () => {
    expect(presentWorkshopAuthoringFailure(
      new WorkshopAuthoringApiError(403, 'WORKSHOP_ACCESS_DENIED', 'private server detail'),
      "Action did not complete",
    )).toBe(messages.en['presentworkshopauthoringfailure.theServiceIsTemporarilyUnavailableTryAgainLater']);
    expect(presentWorkshopAuthoringFailure(
      new DraftMutationRequestError('private server detail', true),
      "Action did not complete",
    )).toMatch(/Couldn’t confirm.*Reload/i);
    expect(presentWorkshopAuthoringFailure(
      new DraftRevisionConflictError('private server detail'),
      "Action did not complete",
    )).toMatch(/updated.*Reload/i);
    expect(presentWorkshopAuthoringFailure(
      new Error('private server detail'),
      "Action did not complete",
    )).toBe("Action did not complete");
  });

  it.each([
    ['MUTABLE_DRAFT_QUOTA_EXCEEDED', "Unpublished quota full"],
    ['PRIVATE_BLOB_QUOTA_EXCEEDED', "Asset storage full"],
    ['SOURCE_SIZE_EXCEEDED', "too large to upload"],
    ['NORMALIZED_SIZE_EXCEEDED', "Reduce the resolution"],
    ['NORMALIZATION_FAILED', "Image processing didn’t finish"],
    ['NORMALIZATION_PROVIDER_UNAVAILABLE', "Image processing is unavailable"],
  ])('distinguishes the %s authoring failure', (code, visibleGuidance) => {
    expect(presentWorkshopAuthoringFailure(
      new WorkshopAuthoringApiError(413, code, 'private server detail'),
      "Action did not complete",
    )).toContain(visibleGuidance);
  });
});

describe('Workshop authoring validation client', () => {
  it.each([null, failureId, 'invalid diagnostic id'])(
    'accepts an optional validated diagnostic header on a rejected submission: %s', async (header) => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
        schemaVersion: 1, data: { code: 'SOURCE_BINDING_INVALID', message: 'private source detail' },
      }), { status: 422, headers: header ? { [LEGACY_WORKSHOP_FAILURE_ID_HEADER]: header } : {} }));
      await expect(submitDraft(draftId, 7)).rejects.toMatchObject({
        name: 'WorkshopAuthoringApiError', status: 422, code: 'SOURCE_BINDING_INVALID',
        failureId: header === failureId ? failureId : null,
      });
    },
  );

  it.each([
    [503, { schemaVersion: 1, data: { code: 'SERVICE_UNAVAILABLE', message: 'private detail' } }],
    [422, { schemaVersion: 2, data: { outcome: 'future' } }],
    [200, { schemaVersion: 1, data: {} }],
  ])('keeps unconfirmed HTTP %s outcomes uncertain with their diagnostic id', async (status, body) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), {
      status, headers: { [LEGACY_WORKSHOP_FAILURE_ID_HEADER]: failureId },
    }));
    await expect(submitDraft(draftId, 7)).rejects.toMatchObject({
      name: 'DraftMutationRequestError', uncertain: true, failureId,
    });
  });

  it('retains diagnostics when reading an authoring section fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      schemaVersion: 1, data: { code: 'SERVICE_UNAVAILABLE', message: 'private detail' },
    }), { status: 503, headers: { [LEGACY_WORKSHOP_FAILURE_ID_HEADER]: failureId } }));
    await expect(getBasicSection(draftId)).rejects.toMatchObject({ failureId, status: 503 });
  });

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
    tags: ['story', 'visual'],
    updatedAt: '2030-01-01T00:00:00.000Z',
  };

  it('keeps the local edit retryable when draft integrity prevents a save', async () => {
    const request = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({
      schemaVersion: 1, data: { code: 'DRAFT_DATA_INVALID', message: 'Draft data unavailable' },
    }, { status: 503, headers: { [LEGACY_WORKSHOP_FAILURE_ID_HEADER]: failureId } }));
    const coordinator = new DraftMutationCoordinator({ draftId, revision: 7 });
    const saved = { revision: 7, value: 'Saved text' };
    coordinator.register('readme', saved, {
      load: async () => saved,
      save: (value, revision) => saveReadmeSection(draftId, revision, value),
    });
    coordinator.update('readme', 'My edit');

    await expect(coordinator.flush('readme')).rejects.toMatchObject({ code: 'DRAFT_DATA_INVALID' });
    expect(coordinator.read('readme')).toMatchObject({
      state: 'error', code: 'DRAFT_DATA_INVALID', failureId, value: 'My edit',
    });

    request.mockResolvedValueOnce(Response.json({
      schemaVersion: 1, data: { draftId, revision: 8, changed: true, payloadBytes: 128 },
    }));
    await coordinator.flush('readme');
    expect(coordinator.getSnapshot()).toMatchObject({
      revision: 8, sections: { readme: { state: 'clean', value: 'My edit' } },
    });
  });

  it('strips same-version envelope and data additions from a newer server', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      schemaVersion: 1,
      envelopeAddition: true,
      data: { ...basic, sameVersionAddition: true },
    }), {
      headers: { 'Content-Type': 'application/json' },
    }));

    await expect(getBasicSection(draftId)).resolves.toEqual(basic);
    expect(fetch).toHaveBeenCalledWith(
      `/workshop/api/drafts/${draftId}/basic`,
      expect.objectContaining({ cache: 'no-store', credentials: 'same-origin' }),
    );
  });

  it('fails closed on an unknown future response version', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      schemaVersion: 2,
      data: basic,
    }), {
      headers: { 'Content-Type': 'application/json' },
    }));

    await expect(getBasicSection(draftId))
      .rejects.toMatchObject({ reason: 'response-incompatible' });
  });

  it('sends the current revision and controlled tags in the basic write body', async () => {
    const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      schemaVersion: 1,
      data: {
        draftId,
        revision: 8,
        changed: true,
        payloadBytes: 128,
      },
    }), {
      headers: { 'Content-Type': 'application/json' },
    }));

    await expect(saveBasicSection(draftId, 7, {
      version: '1.0.0',
      displayName: 'Snow',
      summary: 'A package',
      tags: ['story', 'other'],
    })).resolves.toMatchObject({ revision: 8, changed: true });

    expect(request).toHaveBeenCalledWith(
      `/workshop/api/drafts/${draftId}/basic`,
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({
          schemaVersion: 1,
          data: {
            expectedRevision: 7,
            version: '1.0.0',
            displayName: 'Snow',
            summary: 'A package',
            tags: ['story', 'other'],
          },
        }),
      }),
    );
  });
});

describe('Workshop package creation and editing transport', () => {
  it('sends the stable creation request identity with the package command', async () => {
    const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789a03';
    const workItemId = '01890d57-02d8-7cc1-98a1-123456789a04';
    const createdDraftId = '01890d57-02d8-7cc1-98a1-123456789a05';
    const clientRequestId = '01890d57-02d8-7cc1-98a1-123456789a06';
    const fetchRequest = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(
      JSON.stringify({
        schemaVersion: 1,
        data: {
          packageRecordId,
          packageId: `mod:pub_v1_${'a'.repeat(32)}.snowpack`,
          workItemId,
          draftId: createdDraftId,
          revision: 0,
        },
      }),
      { headers: { 'Content-Type': 'application/json' } },
    ));

    await expect(createWorkshopPackage({
      type: 'mod',
      clientRequestId,
      displayName: '雪景增强',
      slug: 'snowpack',
    })).resolves.toMatchObject({ draftId: createdDraftId });
    expect(fetchRequest).toHaveBeenCalledWith('/workshop/api/authoring/mods', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        schemaVersion: 1,
        data: {
          clientRequestId,
          displayName: '雪景增强',
          slug: 'snowpack',
        },
      }),
    }));
  });

  it('ends a next-version command still unanswered after 15 seconds as an uncertain mutation', async () => {
    const test = makeTestRunner();
    const fetchRequest = vi.spyOn(globalThis, 'fetch').mockImplementation((_input, init) => (
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(init.signal?.reason);
        }, { once: true });
      })
    ));

    const request = createNextVersionDraft(
      '01890d57-02d8-7cc1-98a1-123456789a05',
      '01890d57-02d8-7cc1-98a1-123456789a06',
      { runner: test.runner },
    ).catch((caught: unknown) => caught);
    await test.advance(14_999);
    const openAt14999 = fetchRequest.mock.calls[0]?.[1]?.signal?.aborted === false;
    await test.advance(1);

    expect(openAt14999).toBe(true);
    expect(await request).toMatchObject({
      name: 'DraftMutationRequestError',
      uncertain: true,
      cause: { name: 'TimeoutError' },
    });
    await test.dispose();
    expect(fetchRequest).toHaveBeenCalledWith(
      '/workshop/api/authoring/packages/01890d57-02d8-7cc1-98a1-123456789a05/next-version',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          schemaVersion: 1,
          data: {
            clientRequestId: '01890d57-02d8-7cc1-98a1-123456789a06',
          },
        }),
      }),
    );
  });

  it.each(['PACKAGE_RELEASE_DATA_INVALID', 'PROFILE_USAGE_NOT_FOUND'])(
    'reports a rejected next-version command when the server returns %s',
    async (code) => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
        schemaVersion: 1, data: { code, message: 'Creation refused' },
      }, { status: 503 }));

      await expect(createNextVersionDraft(
        '01890d57-02d8-7cc1-98a1-123456789a05',
        '01890d57-02d8-7cc1-98a1-123456789a06',
      )).rejects.toBeInstanceOf(WorkshopAuthoringApiError);
    },
  );
});

describe('Workshop authoring image upload preflight', () => {
  const uploadIntentId = '01890d57-02d8-7cc1-98a1-123456789a03';
  const uploadStartedAt = Date.parse('2030-01-01T00:00:00.000Z');
  const uploadDeadlineAt = '2030-01-01T00:03:00.000Z';
  const begunEnvelope = () => ({
    schemaVersion: 1,
    data: {
      uploadIntentId,
      status: 'reserved',
      uploadDeadlineAt,
      maximumSizeInBytes: 10 * 1024 * 1024,
      allowedMediaTypes: ['image/jpeg', 'image/png', 'image/webp'],
    },
  });
  const normalizedEnvelope = {
    schemaVersion: 1,
    data: {
      uploadIntentId,
      status: 'ready',
      normalizerVersion: 'static-lossless-webp-v3',
      mimeType: 'image/webp',
      width: 1,
      height: 1,
      byteLength: 4,
      blurDataURL: 'data:image/webp;base64,AAAA',
    },
  };
  const attachedEnvelope = {
    schemaVersion: 1,
    data: {
      draftId,
      assetId: 'asset_01890d57-02d8-7cc1-98a1-123456789a04',
      revision: 8,
      status: 'attached',
    },
  };

  const uploadFailureId = '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10';

  class MockXMLHttpRequest extends EventTarget {
    static readonly instances: MockXMLHttpRequest[] = [];
    static responder: (request: MockXMLHttpRequest) => void = () => undefined;

    readonly upload = new EventTarget();
    readonly requestHeaders = new Headers();
    readonly responseHeaders = new Headers();

    getResponseHeader(name: string): string | null {
      return this.responseHeaders.get(name);
    }
    method = '';
    url = '';
    body: Document | XMLHttpRequestBodyInit | null = null;
    response: unknown = null;
    responseType: XMLHttpRequestResponseType = '';
    status = 0;
    timeout = 0;
    withCredentials = false;

    constructor() {
      super();
      MockXMLHttpRequest.instances.push(this);
    }

    open(method: string, url: string): void {
      this.method = method;
      this.url = url;
    }

    setRequestHeader(name: string, value: string): void {
      this.requestHeaders.set(name, value);
    }

    send(body: Document | XMLHttpRequestBodyInit | null = null): void {
      this.body = body;
      MockXMLHttpRequest.responder(this);
    }
  }

  function progressEvent(loaded: number, total: number): Event {
    const event = new Event('progress');
    Object.defineProperties(event, {
      lengthComputable: { value: true },
      loaded: { value: loaded },
      total: { value: total },
    });
    return event;
  }

  function installXhr(
    responder: (request: MockXMLHttpRequest) => void,
  ): void {
    MockXMLHttpRequest.instances.length = 0;
    MockXMLHttpRequest.responder = responder;
    vi.stubGlobal('XMLHttpRequest', MockXMLHttpRequest);
  }

  const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const JPEG_SIGNATURE = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
  const WEBP_SIGNATURE = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x04, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);

  function validFile(): File {
    return new File(
      [PNG_SIGNATURE],
      'source.png',
      { type: 'image/png' },
    );
  }

  // #1208: a browser that cannot decode the image must not block it; the Worker inspects the bytes.
  it('posts the exact file to normalization with the absolute deadline and progress without decoding it', async () => {
    const decode = vi.fn().mockRejectedValue(new DOMException('The source image could not be decoded.', 'InvalidStateError'));
    vi.stubGlobal('createImageBitmap', decode);
    const onProgress = vi.fn();
    installXhr((request) => {
      request.upload.dispatchEvent(progressEvent(2, 4));
      request.status = 200;
      request.response = normalizedEnvelope;
      request.dispatchEvent(new Event('load'));
    });
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const pathname = String(input);
      if (pathname === '/workshop/api/assets/upload-intents') {
        const command = JSON.parse(String(init?.body)) as { data: Record<string, unknown> };
        expect(command.data.declaredMediaType).toBe('image/png');
        expect(command.data.declaredByteLength).toBe(8);
        return new Response(JSON.stringify(begunEnvelope()), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (pathname.endsWith('/attach')) {
        expect(JSON.parse(String(init?.body))).toMatchObject({
          data: {
            draftId,
            expectedRevision: 7,
            operation: { kind: 'create', path: 'assets/source.webp' },
          },
        });
        return new Response(JSON.stringify(attachedEnvelope), {
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected request: ${pathname}`);
    });
    const file = validFile();

    await expect(uploadAndAttachImage({
      draftId,
      expectedRevision: 7,
      file,
      operation: { kind: 'create', label: 'Source', path: 'assets/source.webp' },
      onProgress,
      now: () => uploadStartedAt,
    })).resolves.toEqual({
      normalized: normalizedEnvelope.data,
      attached: attachedEnvelope.data,
    });

    const xhr = MockXMLHttpRequest.instances[0];
    expect(xhr).toMatchObject({
      method: 'POST',
      url: `/workshop/api/assets/upload-intents/${uploadIntentId}/normalize`,
      withCredentials: true,
      responseType: 'json',
      timeout: 3 * 60 * 1_000,
      body: file,
    });
    expect(xhr?.requestHeaders.get('content-type')).toBe('image/png');
    expect(onProgress).toHaveBeenNthCalledWith(1, 50);
    expect(onProgress).toHaveBeenNthCalledWith(2, 100);
    expect(decode).not.toHaveBeenCalled();
    expect(fetch.mock.calls.some(([pathname]) => String(pathname).endsWith('/cancel')))
      .toBe(false);
  });

  it('best-effort cancels an interrupted binary upload and preserves its error', async () => {
    const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
    setWorkshopClientRemoteReporter(reporter);
    installXhr((request) => request.dispatchEvent(new Event('error')));
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const pathname = String(input);
      if (pathname === '/workshop/api/assets/upload-intents') {
        return new Response(JSON.stringify(begunEnvelope()), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (pathname.endsWith('/cancel')) {
        throw new TypeError('cancellation network failed');
      }
      throw new Error(`Unexpected request: ${pathname}`);
    });

    await expect(uploadAndAttachImage({
      draftId,
      expectedRevision: 7,
      file: validFile(),
      operation: { kind: 'create', label: 'Source', path: 'assets/source.webp' },
      now: () => uploadStartedAt,
    })).rejects.toMatchObject({
      name: 'DraftMutationRequestError',
      uncertain: true,
      message: "The image upload connection was interrupted. Aborting this upload.",
    });
    // The upload is filed like any other request, under its handler's name.
    expect(reporter.reports.map(({ failure }) => failure)).toContainEqual(expect.objectContaining({
      subsystem: 'assets', operation: 'normalize_upload', stage: 'transport', outcome: 'unknown',
      error: { kind: 'DraftMutationRequestError', reason: 'request-failed' },
    }));

    expect(fetch.mock.calls.some(([pathname]) => String(pathname).endsWith('/cancel')))
      .toBe(true);
    expect(fetch.mock.calls.some(([pathname]) => String(pathname).endsWith('/attach')))
      .toBe(false);
  });

  // The shared header, then Workshop's original one that older Workers still send.
  it.each([FAILURE_ID_HEADER, LEGACY_WORKSHOP_FAILURE_ID_HEADER])('cancels a deterministic normalization failure without rewriting it (%s)', async (failureIdHeader) => {
    installXhr((request) => {
      request.status = 422;
      request.responseHeaders.set(failureIdHeader, failureId);
      request.response = {
        schemaVersion: 1,
        data: {
          code: 'NORMALIZATION_FAILED',
          message: 'Image normalization failed',
        },
      };
      request.dispatchEvent(new Event('load'));
    });
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const pathname = String(input);
      if (pathname === '/workshop/api/assets/upload-intents') {
        return new Response(JSON.stringify(begunEnvelope()), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (pathname.endsWith('/cancel')) {
        return new Response(JSON.stringify({
          schemaVersion: 1,
          data: { uploadIntentId, status: 'expired' },
        }), {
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
      now: () => uploadStartedAt,
    })).rejects.toMatchObject({
      name: 'WorkshopAuthoringApiError',
      code: 'NORMALIZATION_FAILED',
      status: 422,
      failureId,
    });

    expect(fetch.mock.calls.some(([pathname]) => String(pathname).endsWith('/cancel')))
      .toBe(true);
  });

  it('rejects a begin response without its required upload deadline', async () => {
    installXhr(() => {
      throw new Error('XMLHttpRequest must not start');
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const pathname = String(input);
      if (pathname === '/workshop/api/assets/upload-intents') {
        const response = begunEnvelope();
        return new Response(JSON.stringify({
          ...response,
          data: { ...response.data, uploadDeadlineAt: undefined },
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
    })).rejects.toThrow("incompatible");

    expect(MockXMLHttpRequest.instances).toHaveLength(0);
  });

  it('surfaces a server dimension rejection once, without attaching or uploading again', async () => {
    installXhr((request) => {
      request.status = 422;
      request.response = {
        schemaVersion: 1,
        data: {
          code: 'SOURCE_PIXEL_LIMIT_EXCEEDED',
          message: 'Source image must not exceed 40000000 pixels',
        },
      };
      request.dispatchEvent(new Event('load'));
    });
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const pathname = String(input);
      if (pathname === '/workshop/api/assets/upload-intents') {
        return new Response(JSON.stringify(begunEnvelope()), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (pathname.endsWith('/cancel')) {
        return new Response(JSON.stringify({
          schemaVersion: 1,
          data: { uploadIntentId, status: 'cancelled' },
        }), {
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected request: ${pathname}`);
    });

    const failure = await uploadAndAttachImage({
      draftId,
      expectedRevision: 7,
      file: validFile(),
      operation: { kind: 'create', label: 'Oversized', path: 'assets/oversized.webp' },
      now: () => uploadStartedAt,
    }).then(() => null, (error: unknown) => error);

    expect(failure).toMatchObject({ name: 'WorkshopAuthoringApiError', code: 'SOURCE_PIXEL_LIMIT_EXCEEDED', status: 422 });
    expect(presentWorkshopAuthoringFailure(failure, undefined, 'en')).toBe(messages.en['failure.imageDimensionsInvalid']);
    expect(MockXMLHttpRequest.instances).toHaveLength(1);
    expect(fetch.mock.calls.some(([pathname]) => String(pathname).endsWith('/attach'))).toBe(false);
    expect(fetch.mock.calls.some(([pathname]) => String(pathname).endsWith('/cancel'))).toBe(true);
  });

  it.each([
    ['a rate limit', { status: 429, retryAfter: '30', response: { schemaVersion: 1, data: { code: 'RATE_LIMITED', message: 'Slow down' } } },
      { code: 'RATE_LIMITED', status: 429, retryAfterMilliseconds: 30_000 }],
    ['a success that is not JSON', { status: 200, response: null }, { reason: 'response-not-json', uncertain: true }],
    ['a success of another shape', { status: 200, response: { schemaVersion: 1 } }, { reason: 'response-incompatible', uncertain: true }],
    ['a proxy error page', { status: 502, response: null }, { status: 502, uncertain: true, failureId: uploadFailureId }],
  ] as const)('names %s from the image service', async (_name, answer, expected) => {
    installXhr((request) => {
      request.status = answer.status;
      request.response = answer.response;
      request.responseHeaders.set('X-DaoYuan-Failure-Id', uploadFailureId);
      if ('retryAfter' in answer) request.responseHeaders.set('Retry-After', answer.retryAfter);
      request.dispatchEvent(new Event('load'));
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => String(input).endsWith('/cancel')
      ? Response.json({ schemaVersion: 1, data: { uploadIntentId, status: 'cancelled' } })
      : Response.json(begunEnvelope(), { status: 201 }));

    await expect(uploadAndAttachImage({
      draftId,
      expectedRevision: 7,
      file: validFile(),
      operation: { kind: 'create', label: 'Source', path: 'assets/source.webp' },
      now: () => uploadStartedAt,
    })).rejects.toMatchObject(expected);
  });

  it('stops on an unreadable file before creating an intent, without blaming its dimensions', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    const file = validFile();
    vi.spyOn(file, 'slice').mockReturnValue(Object.assign(new Blob([PNG_SIGNATURE]), {
      arrayBuffer: () => Promise.reject(new DOMException('The file could not be read.', 'NotReadableError')),
    }));

    await expect(uploadAndAttachImage({
      draftId,
      expectedRevision: 7,
      file,
      operation: { kind: 'create', label: 'Unreadable', path: 'assets/unreadable.webp' },
    })).rejects.toMatchObject({ code: 'IMAGE_UNREADABLE' });

    expect(fetch).not.toHaveBeenCalled();
  });

  // #1205: Android pickers can name a PNG `1000000001.jpg`, so the browser labels it image/jpeg.
  it.each([
    ['a PNG named .jpg', PNG_SIGNATURE, '1000000001.jpg', 'image/jpeg', 'image/png'],
    ['a WebP named .jpg', WEBP_SIGNATURE, '1000000001.jpg', 'image/jpeg', 'image/webp'],
    ['a JPEG named .png', JPEG_SIGNATURE, 'photo.png', 'image/png', 'image/jpeg'],
    ['a PNG without a type', PNG_SIGNATURE, 'photo', '', 'image/png'],
    ['a correctly labelled PNG', PNG_SIGNATURE, 'photo.png', 'image/png', 'image/png'],
  ] as const)('declares the type read from the bytes of %s and sends them unchanged', async (_name, signature, name, label, detected) => {
    installXhr((request) => {
      request.status = 200;
      request.response = normalizedEnvelope;
      request.dispatchEvent(new Event('load'));
    });
    const declared: unknown[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const pathname = String(input);
      if (pathname === '/workshop/api/assets/upload-intents') {
        declared.push((JSON.parse(String(init?.body)) as { data: Record<string, unknown> }).data.declaredMediaType);
        return new Response(JSON.stringify(begunEnvelope()), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (pathname.endsWith('/attach')) {
        return new Response(JSON.stringify(attachedEnvelope), {
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected request: ${pathname}`);
    });
    const file = new File([signature, new Uint8Array(32)], name, { type: label });

    await expect(uploadAndAttachImage({
      draftId,
      expectedRevision: 7,
      file,
      operation: { kind: 'create', label: 'Source', path: 'assets/source.webp' },
      now: () => uploadStartedAt,
    })).resolves.toMatchObject({ attached: attachedEnvelope.data });

    const xhr = MockXMLHttpRequest.instances[0];
    expect(declared).toEqual([detected]);
    expect(xhr?.requestHeaders.get('content-type')).toBe(detected);
    expect(xhr?.body).toBe(file);
  });

  it.each([
    ['GIF bytes labelled JPEG', new TextEncoder().encode('GIF89a'), 'image/jpeg'],
    ['HEIC bytes named .jpg', new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]), 'image/jpeg'],
    ['a truncated PNG signature', PNG_SIGNATURE.subarray(0, 4), 'image/png'],
    ['text labelled GIF', new TextEncoder().encode('not an image'), 'image/gif'],
  ] as const)('rejects %s by content without network I/O', async (_name, bytes, type) => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    const file = new File([bytes], 'source.jpg', { type });

    await expect(uploadAndAttachImage({
      draftId,
      expectedRevision: 7,
      file,
      operation: {
        kind: 'create',
        label: 'Invalid',
        path: 'assets/invalid.webp',
      },
    })).rejects.toMatchObject({ code: 'IMAGE_CONTENT_UNSUPPORTED' });

    expect(fetch).not.toHaveBeenCalled();
  });
});
