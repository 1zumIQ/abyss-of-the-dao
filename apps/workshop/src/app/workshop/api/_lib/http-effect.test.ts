import * as Cause from 'effect/Cause';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import { describe, expect, it } from 'vitest';

import { readFailureKind } from '@daoyuan/effect-kit/failure-run';
import { readFailureStage, serializeFailure } from '@daoyuan/monitoring/failure-phase';
import { readFailureIdHeader } from '@daoyuan/monitoring/failure-reference';
import { WorkshopHttpRejection } from '@daoyuan/workshop-observability/failure';
import { capturedWorkshopFailures } from '@daoyuan/workshop-observability/testing';
import { portStep } from '@daoyuan/effect-kit/ports';

import { respondWorkshopRoute, workshopRouteStep, type WorkshopRouteProjection } from './http-effect';

class AreaError extends Error {
  constructor(readonly code: 'PACKAGE_NOT_FOUND' | 'REVISION_CONFLICT' | 'CATALOG_UNAVAILABLE') {
    super(code);
    this.name = 'AreaError';
  }
}

class CatalogPaused extends Data.TaggedError('CatalogPaused') {}

const statuses = { PACKAGE_NOT_FOUND: 404, REVISION_CONFLICT: 409, CATALOG_UNAVAILABLE: 503, SERVICE_UNAVAILABLE: 503 } as const;

/** An area projection in the shape the Workshop areas use: known codes keep their status, the rest are 503. */
const project: WorkshopRouteProjection = (error) => {
  const code = error instanceof AreaError ? error.code
    : error instanceof CatalogPaused ? 'CATALOG_UNAVAILABLE' : 'SERVICE_UNAVAILABLE';
  const response = Response.json({ schemaVersion: 1, data: { code } }, { status: statuses[code] });
  return { response, status: response.status, code };
};

const request = new Request('https://daoyuan.example/workshop/api/example', { method: 'GET' });

function respond(read: () => Promise<Response>): Promise<Response> {
  return respondWorkshopRoute('example', portStep(read), { request, subsystem: 'registry', operation: 'read_example', project });
}

describe('Workshop route Effect boundary', () => {
  it('answers with the core response and reports nothing', async () => {
    const response = await respond(async () => new Response('ok'));

    expect(await response.text()).toBe('ok');
    expect(capturedWorkshopFailures()).toEqual([]);
  });

  it.each([
    ['not found', 'PACKAGE_NOT_FOUND', 404],
    ['conflict', 'REVISION_CONFLICT', 409],
  ] as const)('answers a declared %s with its area response as a warning', async (_label, code, status) => {
    const failure = new AreaError(code);

    const response = await respond(async () => { throw failure; });

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ schemaVersion: 1, data: { code } });
    const [reported] = capturedWorkshopFailures();
    expect(reported).toMatchObject({ error: failure, failure: { level: 'warning', httpStatus: status } });
    expect(readFailureIdHeader(response.headers)).toBe(reported?.failure?.failureId);
    expect(readFailureKind(failure)).toBe('failure');
  });

  it('reports a defect once as an error with the ID its 503 carries', async () => {
    const defect = new TypeError('unexpected shape');

    const response = await respond(async () => { throw defect; });

    expect(response.status).toBe(503);
    expect(capturedWorkshopFailures()).toHaveLength(1);
    const [reported] = capturedWorkshopFailures();
    expect(reported).toMatchObject({
      error: defect,
      context: { boundary: 'http', subsystem: 'registry', operation: 'read_example' },
      failure: { level: 'error', httpStatus: 503 },
    });
    expect(readFailureIdHeader(response.headers)).toBe(reported?.failure?.failureId);
    expect(readFailureKind(defect)).toBe('defect');
  });

  it('declares a database outage behind a 503 as an upstream failure', async () => {
    const outage = Object.assign(new Error('connection terminated'), { code: '08006' });

    const response = await respond(async () => { throw outage; });

    expect(response.status).toBe(503);
    expect(capturedWorkshopFailures()).toMatchObject([{ error: outage, failure: { level: 'error' } }]);
    expect(readFailureKind(outage)).toBe('failure');
  });

  it('names the failed route by its Effect span when the owner records no phase', async () => {
    const defect = new TypeError('unexpected shape');

    await respond(async () => { throw defect; });

    expect(readFailureStage(defect)).toBe('example.read_example');
  });

  it('builds a fresh response when a cached rejection reaches another request', async () => {
    const defect = new TypeError('catalog unavailable');
    const read = async () => { throw defect; };
    const first = await respond(read);
    await first.json();

    const second = await respondWorkshopRoute('example', portStep(read), {
      request: new Request(request.url), subsystem: 'registry', operation: 'read_next',
      project: () => Response.json({ code: 'RETRY' }, { status: 503 }),
    });

    expect(await second.json()).toEqual({ code: 'RETRY' });
    expect(readFailureIdHeader(second.headers)).toBe(capturedWorkshopFailures()[0]?.failure?.failureId);
  });

  it('projects a primitive rejection once', async () => {
    let projections = 0;
    const counting: WorkshopRouteProjection = (error) => { projections += 1; return project(error); };

    const response = await respondWorkshopRoute('example', portStep(async () => Promise.reject('offline')), {
      request, subsystem: 'registry', operation: 'read_example', project: counting,
    });

    expect(response.status).toBe(503);
    expect(projections).toBe(1);
  });

  it('reports the original failure when the projection itself throws', async () => {
    const original = new TypeError('unexpected shape');
    const projectionError = new RangeError('projection broke');

    const response = await respondWorkshopRoute('example', portStep(async () => { throw original; }), {
      request, subsystem: 'registry', operation: 'read_example', project: () => { throw projectionError; },
    });

    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const [reported] = capturedWorkshopFailures();
    expect(reported).toMatchObject({ error: original, failure: { level: 'error', httpStatus: 503 } });
    expect(readFailureIdHeader(response.headers)).toBe(reported?.failure?.failureId);
    expect(readFailureKind(original)).toBe('defect');
    expect(serializeFailure(original)).toMatchObject({ related: [{ name: 'RangeError' }] });
  });

  it("does not report the request's own cancellation, but reports another failure of a cancelled request", async () => {
    const controller = new AbortController();
    const cancelled = new Request('https://daoyuan.example/workshop/api/example', { signal: controller.signal });
    const options = { request: cancelled, subsystem: 'registry', operation: 'read_example', project } as const;
    controller.abort(new DOMException('The client left.', 'AbortError'));

    const response = await respondWorkshopRoute('example', portStep(() => Promise.reject(cancelled.signal.reason)), options);

    expect(response.status).toBe(503);
    expect(capturedWorkshopFailures()).toEqual([]);

    const outage = new Error('database unavailable');
    await respondWorkshopRoute('example', portStep(() => Promise.reject(outage)), options);
    expect(capturedWorkshopFailures()).toMatchObject([{ error: outage }]);
  });

  it('projects a defect an Effect stage raises as a rejected read was', async () => {
    const defect = new TypeError('unexpected shape');

    const response = await respondWorkshopRoute('example', Effect.sync(() => { throw defect; }), {
      request, subsystem: 'registry', operation: 'read_example', project,
    });

    expect(response.status).toBe(503);
    const [reported] = capturedWorkshopFailures();
    expect(reported).toMatchObject({ error: defect, failure: { level: 'error', httpStatus: 503 } });
    expect(readFailureKind(defect)).toBe('defect');
  });

  it('answers a declared failure of an Effect stage with its area response', async () => {
    const failure = new AreaError('REVISION_CONFLICT');

    const response = await respondWorkshopRoute('example', Effect.fail(failure), {
      request, subsystem: 'registry', operation: 'read_example', project,
    });

    expect(response.status).toBe(409);
    expect(capturedWorkshopFailures()).toMatchObject([{ error: failure, failure: { level: 'warning' } }]);
  });

  it('keeps an inner stage projection instead of projecting it again', async () => {
    let projections = 0;
    const counting: WorkshopRouteProjection = (error) => { projections += 1; return project(error); };
    const inner = workshopRouteStep(() => Promise.reject(new AreaError('PACKAGE_NOT_FOUND')), counting);

    const response = await respondWorkshopRoute('example', inner, {
      request, subsystem: 'registry', operation: 'read_example', project: counting,
    });

    expect(response.status).toBe(404);
    expect(projections).toBe(1);
  });

  it('keeps a defect a defect when its area answers it with a client status', async () => {
    const defect = new AreaError('PACKAGE_NOT_FOUND');

    const response = await respondWorkshopRoute('example', Effect.die(defect), {
      request, subsystem: 'registry', operation: 'read_example', project,
    });

    expect(response.status).toBe(404);
    expect(capturedWorkshopFailures()).toMatchObject([{ error: defect, failure: { httpStatus: 404 } }]);
    expect(readFailureKind(defect)).toBe('defect');
  });

  it.each([
    ['a domain error', () => new AreaError('CATALOG_UNAVAILABLE')],
    ['a tagged error', () => new CatalogPaused()],
  ])('keeps %s declared when its area answers it with 503', async (_label, makeFailure) => {
    const failure = makeFailure();

    const response = await respondWorkshopRoute('example', Effect.fail(failure), {
      request, subsystem: 'registry', operation: 'read_example', project,
    });

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ schemaVersion: 1, data: { code: 'CATALOG_UNAVAILABLE' } });
    expect(capturedWorkshopFailures()).toMatchObject([{ error: failure, failure: { level: 'error', httpStatus: 503 } }]);
    expect(readFailureKind(failure)).toBe('failure');
  });

  it('answers an interruption with the area response and reports nothing', async () => {
    let projections = 0;
    const counting: WorkshopRouteProjection = (error) => { projections += 1; return project(error); };

    const response = await respondWorkshopRoute('example', Effect.interrupt, {
      request, subsystem: 'registry', operation: 'read_example', project: counting,
    });

    expect(response.status).toBe(503);
    expect(readFailureIdHeader(response.headers)).toBeNull();
    expect(capturedWorkshopFailures()).toEqual([]);
    expect(projections).toBe(1);
  });

  it('reports a declared failure once with a defect raised beside it', async () => {
    const failure = new AreaError('REVISION_CONFLICT');
    const cleanup = new TypeError('release failed');

    const response = await respondWorkshopRoute('example', Effect.failCause(Cause.combine(Cause.fail(failure), Cause.die(cleanup))), {
      request, subsystem: 'registry', operation: 'read_example', project,
    });

    expect(response.status).toBe(409);
    expect(capturedWorkshopFailures()).toMatchObject([{ error: failure }]);
    expect(readFailureKind(failure)).toBe('failure');
    expect(readFailureKind(cleanup)).toBe('defect');
    expect(serializeFailure(failure)).toMatchObject({ related: [{ name: 'TypeError', message: 'release failed' }] });
  });

  it('reports a failure and its finalizer defect together, as the Cause gives them', async () => {
    const failure = new AreaError('REVISION_CONFLICT');
    const cleanup = new TypeError('release failed');
    // A finalizer that dies makes the whole Cause defects; the failure keeps its place as the primary.
    const read = Effect.fail(failure).pipe(Effect.ensuring(Effect.die(cleanup)));

    const response = await respondWorkshopRoute('example', read, { request, subsystem: 'registry', operation: 'read_example', project });

    expect(response.status).toBe(409);
    expect(capturedWorkshopFailures()).toMatchObject([{ error: failure }]);
    expect(readFailureKind(failure)).toBe('defect');
    expect(serializeFailure(failure)).toMatchObject({ related: [{ name: 'TypeError', message: 'release failed' }] });
  });

  it('keeps what failed beside a stage projection that passes through', async () => {
    let projections = 0;
    const counting: WorkshopRouteProjection = (error) => { projections += 1; return project(error); };
    const failure = new AreaError('PACKAGE_NOT_FOUND');
    const cleanup = new TypeError('release failed');
    const inner = workshopRouteStep(() => Promise.reject(failure), counting).pipe(Effect.ensuring(Effect.die(cleanup)));

    const response = await respondWorkshopRoute('example', inner, {
      request, subsystem: 'registry', operation: 'read_example', project: counting,
    });

    expect(response.status).toBe(404);
    expect(projections).toBe(1);
    expect(capturedWorkshopFailures()).toMatchObject([{ error: failure }]);
    expect(readFailureKind(failure)).toBe('failure');
    expect(serializeFailure(failure)).toMatchObject({ related: [{ name: 'TypeError', message: 'release failed' }] });
  });

  it('answers a rejection that carries its response without reporting it', async () => {
    const quota = new Response(null, { status: 429, headers: { 'Retry-After': '7' } });

    const response = await respond(async () => { throw new WorkshopHttpRejection(quota); });

    expect(response).toBe(quota);
    expect(capturedWorkshopFailures()).toEqual([]);
  });
});
