import { translate, type Locale } from '@daoyuan/i18n/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  presentWorkshopMutationFailure,
  presentWorkshopMutationFailureFacts,
  refreshWorkshopProjection,
  sendWorkshopMutation,
  WorkshopMutationError,
  workshopMutationErrorSchema,
  workshopDataFailureDetails,
  workshopMutationFailureDetails,
  withWorkshopFailureUpload,
} from './client-http';
import { requestWorkshopData } from '@daoyuan/workshop-client/data';
import { messages } from './messages';
import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';
import { reportWorkshopClientFailure, setWorkshopClientRemoteReporter } from '@daoyuan/workshop-observability/browser-reporter';
import { formatWorkshopFailureDetails } from '@daoyuan/workshop-observability/support';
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
      error: new WorkshopMutationError('detail', 200, null, true, null, undefined, 'result'),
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
        new WorkshopMutationError('Private internal English diagnostic', 200, mismatch.code, true, null, undefined, 'result'),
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
    expect(workshopMutationFailureDetails(new WorkshopMutationError('detail', 409, 'STALE', false, failureId), 'op')).toMatchObject({
      failureId, code: 'STALE', operation: 'op', stage: 'rejected', httpStatus: 409, outcome: 'rejected',
    });
    expect(workshopMutationFailureDetails(new WorkshopMutationError('detail', 502, null, true, failureId, undefined, 'response'), 'op'))
      .toMatchObject({ outcome: 'unconfirmed', stage: 'response', httpStatus: 502 });
    expect(workshopMutationFailureDetails(new WorkshopMutationError('detail', null, null, false, null, undefined, 'not-sent'), 'op'))
      .toMatchObject({ outcome: 'not_sent' });
    expect(workshopMutationFailureDetails(new Error('other'), 'op')).toBeNull();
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
    expect(await refreshWorkshopProjection()).toBe(true);
    expect(await refreshWorkshopProjection(vi.fn().mockResolvedValue(undefined)))
      .toBe(true);
    expect(await refreshWorkshopProjection(vi.fn().mockRejectedValue(
      new Error('private refresh detail'),
    ))).toBe(false);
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

  it('keeps the server failure ID and Ray ID of a rejected mutation', async () => {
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
    })).rejects.toMatchObject({ status: 503, failureId, requestId: '8f3a1b2c3d4e5f60-NRT' });
  });

  describe('per-failure send', () => {
    const failureId = '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10';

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
      const details = workshopMutationFailureDetails(error, 'review_decision');

      expect(details).toMatchObject({ failureId, requestId: '8f3a1b2c3d4e5f60-NRT', code: 'REVIEW_UNAVAILABLE' });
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

      expect(workshopMutationFailureDetails(error, 'create_package')).toMatchObject({
        failureId, code: 'PACKAGE_SLUG_CONFLICT', httpStatus: 409, upload: null,
      });
      expect(reporter.reports).toEqual([]);
    });

    it('gives a failure without a server ID one browser reference for the report and the upload', async () => {
      const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
      setWorkshopClientRemoteReporter(reporter);
      const error = await rejectedMutation(new TypeError('private network detail'));
      const details = workshopMutationFailureDetails(error, 'review_decision');

      expect(details?.failureId).toMatch(/^[0-9a-f-]{36}$/u);
      expect(workshopMutationFailureDetails(error, 'review_decision')?.upload).toBe(details?.upload);
      await details?.upload?.();
      expect(reporter.reports.at(-1)?.failure.failureId).toBe(details?.failureId);
    });

    async function failedRead(response: Response): Promise<unknown> {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
      return requestWorkshopData('/workshop/api/drafts?page=2', z.unknown())
        .then(() => { throw new Error('expected a rejection'); }, (error: unknown) => error);
    }

    it('sends a failed data read as the shared read under its server failure ID', async () => {
      const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
      setWorkshopClientRemoteReporter(reporter);
      const error = await failedRead(new Response(JSON.stringify({
        schemaVersion: 1, data: { code: 'SERVICE_UNAVAILABLE', message: 'private detail' },
      }), { status: 503, headers: { 'X-DaoYuan-Failure-Id': failureId, 'cf-ray': '8f3a1b2c3d4e5f60-NRT' } }));
      const details = workshopDataFailureDetails(error);

      expect(details).toMatchObject({ failureId, operation: 'request_data', httpStatus: 503, requestId: '8f3a1b2c3d4e5f60-NRT' });
      await expect(details?.upload?.()).resolves.toBe('sent');
      expect(reporter.reports.at(-1)?.failure).toMatchObject({
        failureId, subsystem: 'observability', operation: 'request_data', endpoint: '/workshop/api/drafts',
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

    it('names a server-rendered failure by its render digest and offers no send, as the server recorded it', () => {
      const error = Object.assign(new Error('An error occurred in the Server Components render.'), { digest: '3985550598' });
      const context = { subsystem: 'review', operation: 'render_review' } as const;
      reportWorkshopClientFailure(error, context, { logToConsole: false });

      const details = withWorkshopFailureUpload({ operation: 'render_review' }, error, context);

      expect(details.upload).toBeNull();
      const report = formatWorkshopFailureDetails(details);
      expect(report).toContain('Render digest: 3985550598');
      expect(report).not.toContain('Diagnostic ID');
    });

    it('offers no send for a mutation error it did not send', () => {
      expect(workshopMutationFailureDetails(new WorkshopMutationError('detail', 409), 'op')?.upload).toBeUndefined();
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
