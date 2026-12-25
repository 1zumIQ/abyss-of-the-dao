import { translate, type Locale } from '@daoyuan/i18n/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as z from 'zod';

import {
  presentWorkshopMutationFailure,
  presentWorkshopMutationFailureFacts,
  refreshWorkshopProjection,
  sendWorkshopMutation,
  WorkshopMutationError,
  workshopMutationErrorSchema,
  workshopDataFailureDetails,
  workshopMutationFailureDetails,
} from './client-http';
import { requestWorkshopData, WorkshopDataError } from '@daoyuan/workshop-client/data';
import { messages } from './messages';
import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';
import { noteWorkshopClientFailure, setWorkshopClientRemoteReporter } from '@daoyuan/workshop-observability/browser-reporter';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';

const t = (key: keyof typeof messages.en, locale: Locale = 'en') => translate(messages, locale, key);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Workshop shell mutation HTTP errors', () => {
  it.each([
    { failure: 'a 401', error: new WorkshopMutationError('private server detail', 401), key: 'mutationfailure.sessionExpired' },
    { failure: 'a 403', error: new WorkshopMutationError('private server detail', 403), key: 'mutationfailure.forbidden' },
    {
      failure: 'a denied Workshop access check',
      error: new WorkshopMutationError('private server detail', 403, 'WORKSHOP_ACCESS_DENIED'),
      key: 'mutationfailure.serviceUnavailable',
    },
    { failure: 'a 429', error: new WorkshopMutationError('private server detail', 429), key: 'mutationfailure.rateLimited' },
    {
      failure: 'an unconfirmed transport outcome',
      error: new WorkshopMutationError('safe client uncertainty', null, null, true),
      key: 'mutationfailure.networkUnconfirmed',
    },
    {
      failure: 'an incomplete result',
      error: new WorkshopMutationError('detail', 200, null, true, null, undefined, 'response-incompatible'),
      key: 'mutationfailure.incompleteState',
    },
  ] as const)('presents $failure with shared copy instead of server detail', ({ error, key }) => {
    expect(presentWorkshopMutationFailure(error, 'The action did not complete')).toBe(t(key));
  });

  it.each([
    ['a non-mutation error', new Error('private')],
    ['an unshared status', new WorkshopMutationError('detail', 400)],
  ])('falls back to the caller copy for %s', (_failure, error) => {
    expect(presentWorkshopMutationFailure(error, 'The action did not complete')).toBe('The action did not complete');
  });

  it.each(['en', 'zh'] as const)('presents the shared copy in %s', (locale) => {
    expect(presentWorkshopMutationFailure(new WorkshopMutationError('detail', 401), 'fallback', locale))
      .toBe(t('mutationfailure.sessionExpired', locale));
    expect(presentWorkshopMutationFailure(new WorkshopMutationError('detail', null, null, true), 'fallback', locale))
      .toBe(t('mutationfailure.networkUnconfirmed', locale));
  });

  describe('request facts', () => {
    const mismatch = {
      status: 200, code: 'MUTATION_OUTCOME_MISMATCH', outcomeUnknown: true,
      failureId: null, stage: 'result' as const,
    };

    it.each(['en', 'zh'] as const)('presents a mismatched outcome in %s', (locale) => {
      expect(presentWorkshopMutationFailureFacts(mismatch, 'The action failed.', locale))
        .toBe(t('mutationfailure.outcomeMismatch', locale));
    });

    it('presents a mismatched outcome error without its diagnostic message', () => {
      const presented = presentWorkshopMutationFailure(
        new WorkshopMutationError('Private internal English diagnostic', 200, mismatch.code, true, null, undefined, 'response-incompatible'),
        '操作失败。', 'zh',
      );

      expect(presented).toBe(t('mutationfailure.outcomeMismatch', 'zh'));
    });

    it.each([
      ['an unknown code', { ...mismatch, status: 400, code: 'FUTURE_CODE', outcomeUnknown: false }],
      ['no facts', null],
    ])('falls back to the caller copy for %s', (_facts, facts) => {
      expect(presentWorkshopMutationFailureFacts(facts, '操作失败。', 'zh')).toBe('操作失败。');
    });
  });

  it('keeps the correlation, status and known outcome as copyable facts', () => {
    const failureId = '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10';
    const report = { subsystem: 'review', operation: 'decide_submission' } as const;
    expect(workshopMutationFailureDetails(new WorkshopMutationError('detail', 409, 'STALE', false, failureId), report)).toMatchObject({
      failureId, code: 'STALE', operation: 'decide_submission', stage: 'rejected', reason: 'http-status', httpStatus: 409, outcome: 'rejected',
    });
    expect(workshopMutationFailureDetails(new WorkshopMutationError('detail', 200, null, true, null, undefined, 'response-interrupted'), report))
      .toMatchObject({ outcome: 'unknown', stage: 'response', reason: 'response-interrupted', httpStatus: 200 });
    expect(workshopMutationFailureDetails(new WorkshopMutationError('detail', null, null, false, null, undefined, 'not-sent'), report))
      .toMatchObject({ outcome: 'not_submitted', stage: 'not-sent' });
    expect(workshopMutationFailureDetails(new Error('other'), report)).toBeNull();
  });

  it('strips same-version additions and fails closed on future schemas', () => {
    expect(workshopMutationErrorSchema.parse({
      schemaVersion: 1,
      envelopeExtension: true,
      data: {
        code: 'INVALID_REQUEST',
        message: 'Invalid',
        internalDetail: 'private',
      },
    })).toEqual({
      schemaVersion: 1,
      data: { code: 'INVALID_REQUEST', message: 'Invalid' },
    });
    expect(workshopMutationErrorSchema.safeParse({
      schemaVersion: 2,
      data: { code: 'INVALID_REQUEST', message: 'Invalid' },
    }).success).toBe(false);
  });

  it('reports refresh failure without reclassifying a committed command', async () => {
    const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
    setWorkshopClientRemoteReporter(reporter);
    const read = new WorkshopDataError('http-status', 'refused', 404);
    noteWorkshopClientFailure(read, { subsystem: 'review', operation: 'get_submission' });
    const defect = new TypeError('private refresh detail');
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(await refreshWorkshopProjection()).toEqual({ ok: true });
    expect(await refreshWorkshopProjection(async () => undefined)).toEqual({ ok: true });
    // The read's client filed its own failure; a bug around it is reported here.
    expect(await refreshWorkshopProjection(async () => { throw read; })).toEqual({ ok: false, error: read });
    expect(await refreshWorkshopProjection(() => { throw defect; })).toEqual({ ok: false, error: defect });
    expect(reporter.reports.map(({ error }) => error)).toEqual([defect]);
    expect(log).toHaveBeenCalledOnce();
  });

  it('claims no refusal for a server error that does not state its outcome', () => {
    const report = { subsystem: 'review', operation: 'decide_submission' } as const;
    // The connection may have dropped during the commit.
    expect(workshopMutationFailureDetails(new WorkshopMutationError('unavailable', 503, 'SERVICE_UNAVAILABLE'), report))
      .toMatchObject({ outcome: 'unknown', httpStatus: 503 });
  });

  it('preserves a command identity for an explicit unknown server outcome', async () => {
    vi.stubGlobal('window', {
      location: {
        origin: 'https://daoyuan.example',
        href: 'https://daoyuan.example/workshop/review',
      },
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      schemaVersion: 1,
      data: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'private server detail',
        outcomeUnknown: true,
      },
    }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    })));

    await expect(sendWorkshopMutation({
      pathname: '/workshop/api/review/publications/example/attempts',
      body: {},
      responseSchema: z.unknown(),
      report: { subsystem: 'publication', operation: 'retry_publication' },
    })).rejects.toMatchObject({
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      outcomeUnknown: true,
    });
  });

  it('keeps the server failure ID of a mutation a proxy answered', async () => {
    vi.stubGlobal('window', {
      location: {
        origin: 'https://daoyuan.example',
        href: 'https://daoyuan.example/workshop/review',
      },
    });
    const failureId = '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('unavailable', {
      status: 503,
      headers: { 'X-DaoYuan-Failure-Id': failureId, 'cf-ray': '8f3a1b2c3d4e5f60-NRT' },
    })));

    await expect(sendWorkshopMutation({
      pathname: '/workshop/api/review/submissions/example/decisions',
      body: {},
      responseSchema: z.unknown(),
      report: { subsystem: 'review', operation: 'decide_submission' },
    })).rejects.toMatchObject({ status: 503, failureId, reason: 'http-status', outcomeUnknown: true });
  });

  describe('per-failure send', () => {
    const failureId = '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10';
    // What a surface would name the failure if its client had not.
    const surface = { subsystem: 'observability', operation: 'show_decision' } as const;

    async function rejectedMutation(response: Response | Error): Promise<unknown> {
      vi.stubGlobal('window', {
        location: { origin: 'https://daoyuan.example', href: 'https://daoyuan.example/workshop/review' },
      });
      vi.stubGlobal('fetch', response instanceof Error ? vi.fn().mockRejectedValue(response) : vi.fn().mockResolvedValue(response));
      return sendWorkshopMutation({
        pathname: '/workshop/api/review/submissions/example/decisions',
        body: {},
        responseSchema: z.unknown(),
        report: { subsystem: 'review', operation: 'decide_submission' },
      }).then(() => { throw new Error('expected a rejection'); }, (error: unknown) => error);
    }

    it('sends a reported server failure under the server failure ID the copied report shows', async () => {
      const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
      setWorkshopClientRemoteReporter(reporter);
      const error = await rejectedMutation(new Response(JSON.stringify({
        schemaVersion: 1, data: { code: 'REVIEW_UNAVAILABLE', message: 'private server detail' },
      }), { status: 503, headers: { 'X-DaoYuan-Failure-Id': failureId, 'cf-ray': '8f3a1b2c3d4e5f60-NRT' } }));
      const details = workshopMutationFailureDetails(error, surface);

      expect(details).toMatchObject({
        failureId, operation: 'decide_submission', requestId: '8f3a1b2c3d4e5f60-NRT', code: 'REVIEW_UNAVAILABLE',
      });
      await expect(details?.upload?.()).resolves.toBe('sent');
      expect(reporter.reports.at(-1)?.failure).toMatchObject({
        failureId, subsystem: 'review', operation: 'decide_submission', requestId: '8f3a1b2c3d4e5f60-NRT',
      });
    });

    it('keeps a rejection the transport does not report copy-only', async () => {
      const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
      setWorkshopClientRemoteReporter(reporter);
      const error = await rejectedMutation(new Response(JSON.stringify({
        schemaVersion: 1, data: { code: 'PACKAGE_SLUG_CONFLICT', message: 'private server detail' },
      }), { status: 409, headers: { 'X-DaoYuan-Failure-Id': failureId } }));

      expect(workshopMutationFailureDetails(error, surface)).toMatchObject({
        failureId, code: 'PACKAGE_SLUG_CONFLICT', httpStatus: 409, upload: null,
      });
      expect(reporter.reports).toEqual([]);
    });

    it('gives a failure without a server ID one browser reference for the report and the upload', async () => {
      const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
      setWorkshopClientRemoteReporter(reporter);
      const error = await rejectedMutation(new TypeError('private network detail'));
      const details = workshopMutationFailureDetails(error, surface);

      expect(details?.failureId).toMatch(/^[0-9a-f-]{36}$/u);
      expect(workshopMutationFailureDetails(error, surface)?.upload).toBe(details?.upload);
      await details?.upload?.();
      expect(reporter.reports.at(-1)?.failure.failureId).toBe(details?.failureId);
    });

    async function failedRead(response: Response): Promise<unknown> {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
      return requestWorkshopData('/workshop/api/drafts?page=2', z.unknown(), { subsystem: 'authoring', operation: 'get_dashboard_page' })
        .then(() => { throw new Error('expected a rejection'); }, (error: unknown) => error);
    }

    it('sends a failed data read under its own operation and its server failure ID', async () => {
      const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
      setWorkshopClientRemoteReporter(reporter);
      const error = await failedRead(new Response(JSON.stringify({
        schemaVersion: 1, data: { code: 'SERVICE_UNAVAILABLE', message: 'private detail' },
      }), { status: 503, headers: { 'X-DaoYuan-Failure-Id': failureId, 'cf-ray': '8f3a1b2c3d4e5f60-NRT' } }));
      const details = workshopDataFailureDetails(error);

      expect(details).toMatchObject({ failureId, operation: 'get_dashboard_page', httpStatus: 503, requestId: '8f3a1b2c3d4e5f60-NRT' });
      await expect(details.upload?.()).resolves.toBe('sent');
      expect(reporter.reports.at(-1)?.failure).toMatchObject({
        failureId, subsystem: 'authoring', operation: 'get_dashboard_page', endpoint: '/workshop/api/drafts',
      });
    });

    it('keeps a data read the transport does not report copy-only', async () => {
      const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
      setWorkshopClientRemoteReporter(reporter);
      const error = await failedRead(new Response(JSON.stringify({
        schemaVersion: 1, data: { code: 'NOT_FOUND', message: 'private detail' },
      }), { status: 404, headers: { 'X-DaoYuan-Failure-Id': failureId } }));

      expect(workshopDataFailureDetails(error)).toMatchObject({ failureId, httpStatus: 404, upload: null });
      expect(reporter.reports).toEqual([]);
    });

    it.each([
      ['a proxy page', new Response('<html>', { status: 403 }), true],
      ['an unknown envelope', Response.json({ schemaVersion: 9 }, { status: 409 }), true],
      ['the edge rate limit', new Response('error code: 1015', { status: 429 }), false],
    ])('tells a server refusal from %s', async (_answer, response, reported) => {
      const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
      setWorkshopClientRemoteReporter(reporter);

      await failedRead(response);

      expect(reporter.reports).toHaveLength(reported ? 1 : 0);
    });

    it('takes a bare 4xx for the answer of an endpoint that refuses with a status alone', async () => {
      const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
      setWorkshopClientRemoteReporter(reporter);
      const send = vi.fn(async () => new Response(null, { status: 404 }));

      await expect(requestWorkshopData('/workshop/api/preview', z.unknown(), { subsystem: 'registry', operation: 'read_entry_preview' }, {
        fetch: send, bodilessRefusals: true,
      })).rejects.toMatchObject({ reason: 'http-status', status: 404 });

      expect(send).toHaveBeenCalledOnce();
      expect(reporter.reports).toEqual([]);
    });

    it('stays quiet when the caller or the page gives the request up', async () => {
      const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
      setWorkshopClientRemoteReporter(reporter);
      const page = new EventTarget();
      vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
      vi.stubGlobal('removeEventListener', page.removeEventListener.bind(page));
      const caller = new AbortController();
      const endings = [
        () => caller.abort(),
        () => page.dispatchEvent(new Event('pagehide')),
      ];

      for (const end of endings) {
        vi.stubGlobal('fetch', async () => { end(); throw new DOMException('Aborted', 'AbortError'); });
        await expect(requestWorkshopData('/workshop/api/drafts', z.unknown(), { subsystem: 'authoring', operation: 'get_draft' }, {
          ...(end === endings[0] ? { signal: caller.signal } : {}),
        })).rejects.toMatchObject({ reason: 'request-failed' });
      }

      expect(reporter.reports).toEqual([]);
    });

    it('offers no send for a mutation error it did not send', () => {
      expect(workshopMutationFailureDetails(new WorkshopMutationError('detail', 409), surface)?.upload).toBeNull();
    });
  });

  it.each([
    { kind: 'structured admission rejection', body: JSON.stringify({
      schemaVersion: 1,
      data: { code: 'WORKSHOP_ACCESS_UNAVAILABLE', message: 'Access could not be checked.' },
    }), contentType: 'application/json', outcomeUnknown: false },
    { kind: 'non-JSON failure', body: 'unavailable', contentType: 'text/plain', outcomeUnknown: true },
  ])('preserves outcome certainty for a 503 $kind', async ({ body, contentType, outcomeUnknown }) => {
    vi.stubGlobal('window', {
      location: {
        origin: 'https://daoyuan.example',
        href: 'https://daoyuan.example/workshop/review',
      },
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, {
      status: 503,
      headers: { 'Content-Type': contentType },
    })));

    await expect(sendWorkshopMutation({
      pathname: '/workshop/api/review/publications/example/attempts',
      body: {},
      responseSchema: z.unknown(),
      report: { subsystem: 'publication', operation: 'retry_publication' },
    })).rejects.toMatchObject({ status: 503, outcomeUnknown });
  });
});
