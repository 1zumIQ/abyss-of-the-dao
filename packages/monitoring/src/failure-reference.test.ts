import { describe, expect, it, vi } from 'vitest';

import {
  createFailureId,
  daoyuanFailureTags,
  failureIdHeaderEntries,
  isReportingEnvironment,
  readFailureIdHeader,
  readRayIdHeader,
  readRenderDigest,
  setFailureIdHeaders,
} from '@daoyuan/monitoring/failure-reference';

const failureId = '6f1d2c3b-4a59-4e68-8d7c-1b2a3c4d5e6f';

describe('failure reference', () => {
  it('reads the shared header first and Workshop\'s original header as a fallback', () => {
    const other = '0a1b2c3d-4e5f-4a6b-9c7d-8e9f0a1b2c3d';
    expect(readFailureIdHeader(new Headers({ 'X-DaoYuan-Failure-Id': failureId, 'X-Workshop-Failure-Id': other })))
      .toBe(failureId);
    expect(readFailureIdHeader(new Headers({ 'X-Workshop-Failure-Id': other }))).toBe(other);
  });

  it.each([
    ['a missing header', {}],
    ['a value that is not a UUID', { 'X-DaoYuan-Failure-Id': 'not-an-id' }],
    ['the placeholder of an older generator', { 'X-Workshop-Failure-Id': '00000000-0000-4000-8000-000000000000' }],
  ])('trusts no ID from %s', (_case, headers) => {
    expect(readFailureIdHeader(new Headers(headers))).toBeNull();
  });

  it('sends Workshop\'s original header only when asked', () => {
    const shared = new Headers();
    setFailureIdHeaders(shared, failureId);
    expect([...shared.keys()]).toEqual(['x-daoyuan-failure-id']);

    const both = new Headers();
    setFailureIdHeaders(both, failureId, { legacyWorkshop: true });
    expect(both.get('X-Workshop-Failure-Id')).toBe(failureId);
    expect(readFailureIdHeader(both)).toBe(failureId);

    expect(failureIdHeaderEntries(null)).toEqual({});
    expect(failureIdHeaderEntries(failureId, { legacyWorkshop: true })).toEqual({
      'X-DaoYuan-Failure-Id': failureId,
      'X-Workshop-Failure-Id': failureId,
    });
  });

  it.each([
    ['an HTTP frame, which has no randomUUID', { getRandomValues: crypto.getRandomValues.bind(crypto) }],
    ['a runtime without Web Crypto', undefined],
  ])('creates distinct IDs every reader accepts in %s', (_runtime, webCrypto) => {
    vi.stubGlobal('crypto', webCrypto);
    try {
      const created = createFailureId();
      expect(readFailureIdHeader(new Headers({ 'X-DaoYuan-Failure-Id': created }))).toBe(created);
      expect(createFailureId()).not.toBe(created);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('reads a Cloudflare Ray ID and nothing else from cf-ray', () => {
    expect(readRayIdHeader(new Headers({ 'cf-ray': '8f3a1b2c3d4e5f60-NRT' }))).toBe('8f3a1b2c3d4e5f60-NRT');
    expect(readRayIdHeader(new Headers({ 'cf-ray': '8f3a1b2c3d4e5f60' }))).toBe('8f3a1b2c3d4e5f60');
    expect(readRayIdHeader(new Headers({ 'cf-ray': 'injected value' }))).toBeNull();
    expect(readRayIdHeader(new Headers())).toBeNull();
  });

  it('maps the same facts to the same tags in every app and drops free text', () => {
    expect(daoyuanFailureTags({
      failureId,
      actionId: 'action-1',
      requestId: '8f3a1b2c3d4e5f60-NRT',
      workItemId: 'publication-1',
      executionId: undefined,
      operation: 'decide_submission',
      stage: 'draft_persistence',
      reason: 'The draft could not be saved',
      outcome: 'unknown',
      renderDigest: '3985550598',
    })).toEqual({
      'daoyuan.failure_id': failureId,
      'daoyuan.action_id': 'action-1',
      'daoyuan.request_id': '8f3a1b2c3d4e5f60-NRT',
      'daoyuan.work_item_id': 'publication-1',
      'daoyuan.operation': 'decide_submission',
      'daoyuan.stage': 'draft_persistence',
      'daoyuan.outcome': 'unknown',
      'daoyuan.render_digest': '3985550598',
    });
    expect(daoyuanFailureTags({ operation: 'x'.repeat(201), stage: 7 })).toEqual({ 'daoyuan.stage': '7' });
  });

  it('reads the render digest of a server-rendered error', () => {
    expect(readRenderDigest(Object.assign(new Error('An error occurred in the Server Components render.'), {
      digest: '3985550598',
    }))).toBe('3985550598');
  });

  it.each([
    ['an error without a digest', new Error('client failure')],
    ['a redirect signal', Object.assign(new Error('NEXT_REDIRECT'), { digest: 'NEXT_REDIRECT;replace;/login;307;' })],
    ['a not-found signal', Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;404'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;404' })],
    ['a numeric digest', Object.assign(new Error('failure'), { digest: 3985550598 })],
    ['a digest getter that throws', Object.defineProperty(new Error('failure'), 'digest', { get() { throw new Error('x'); } })],
    ['a thrown string', '3985550598'],
  ])('reads no render digest from %s', (_case, error) => {
    expect(readRenderDigest(error)).toBeNull();
  });

  it.each([
    ['production', true],
    ['preview', true],
    [undefined, true],
    ['development', false],
    ['test', false],
  ] as const)('treats %s as a reporting environment: %s', (environment, reports) => {
    expect(isReportingEnvironment(environment)).toBe(reports);
  });
});
