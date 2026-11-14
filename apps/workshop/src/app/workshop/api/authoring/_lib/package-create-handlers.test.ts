import { afterEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { reportWorkshopServerFailure } from '@daoyuan/workshop-observability/server';
import { recordFailurePhase } from '@daoyuan/monitoring/failure-phase';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

import { createWorkshopPackageCreateHttpHandlers } from './package-create-handlers';

const origin = 'https://daoyuan.example';
const environment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  PUBLIC_SITE_ORIGIN: origin,
});
const clientRequestId = '01890d57-02d8-7cc1-98a1-123456789abf';

function request(body: unknown): Request {
  return new Request(`${origin}/workshop/api/authoring/mods`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Origin: origin,
      'Sec-Fetch-Site': 'same-origin',
    },
    body: JSON.stringify(body),
  });
}

function requestIdentity(error = new Error('Unexpected identity mutation')) {
  return {
    readActor: vi.fn(async () => null),
    withExistingActor: vi.fn(async () => null),
    withMutationActor: vi.fn(async () => { throw error; }),
  } satisfies WorkshopRequestIdentity<WorkshopDatabaseTransaction>;
}

afterEach(() => installWorkshopFailureReporter(() => undefined));

describe('Workshop package-create HTTP handlers', () => {
  it.each([
    ['createMod', 'create_mod'],
    ['createDlc', 'create_dlc'],
  ] as const)('keeps the %s operation on an early configuration failure', async (handlerName, operation) => {
    const reports: SanitizedWorkshopFailure[] = [];
    installWorkshopFailureReporter((error, context) => {
      const report = reportWorkshopServerFailure(error, 'cloudflare-worker', context);
      if (report) reports.push(report);
      return report;
    });
    const identity = requestIdentity();
    const handlers = createWorkshopPackageCreateHttpHandlers({
      requestIdentity: identity,
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
    });
    const currentRequest = request({});

    const response = await handlers[handlerName](currentRequest);

    expect(response.status).toBe(503);
    expect(currentRequest.bodyUsed).toBe(false);
    expect(identity.withMutationActor).not.toHaveBeenCalled();
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      operation,
      httpStatus: 503,
      httpCode: 'SERVICE_UNAVAILABLE',
      error: { phase: 'mutation_boundary', classification: 'configuration' },
    });
    expect(response.headers.get('X-Workshop-Failure-Id')).toBe(reports[0]!.failureId);
  });

  it('checks the exact zone flag before consuming the body or opening identity mutation', async () => {
    const identity = requestIdentity();
    const handlers = createWorkshopPackageCreateHttpHandlers({
      requestIdentity: identity,
      environment: { ...environment, DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' },
    });
    const currentRequest = request({
      schemaVersion: 1,
      data: { clientRequestId, displayName: 'Snow', slug: 'snow' },
    });

    const response = await handlers.createMod(currentRequest);

    expect(response.status).toBe(404);
    expect(currentRequest.bodyUsed).toBe(false);
    expect(identity.withMutationActor).not.toHaveBeenCalled();
  });

  it('maps only the known package-slug constraint to the stable conflict response', async () => {
    const reports: SanitizedWorkshopFailure[] = [];
    installWorkshopFailureReporter((error, context) => {
      const report = reportWorkshopServerFailure(error, 'cloudflare-worker', context);
      if (report) reports.push(report);
      return report;
    });
    const error = Object.assign(new Error('private SQL and unique conflict detail'), {
      code: '23505',
      constraint: 'workshop_packages_mod_owner_slug_unique',
    });
    recordFailurePhase(error, 'profile_mutation', 12);
    const handlers = createWorkshopPackageCreateHttpHandlers({
      requestIdentity: requestIdentity(error),
      environment,
    });

    const response = await handlers.createMod(request({
      schemaVersion: 1,
      data: { clientRequestId, displayName: 'Snow', slug: 'snow' },
    }));

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      data: { code: 'PACKAGE_SLUG_CONFLICT' },
    });
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      operation: 'create_mod',
      httpStatus: 409,
      httpCode: 'PACKAGE_SLUG_CONFLICT',
      error: { phase: 'profile_mutation', classification: 'database_constraint', code: '23505' },
    });
    expect(response.headers.get('X-Workshop-Failure-Id')).toBe(reports[0]!.failureId);
    expect(JSON.stringify(reports)).not.toContain(error.message);
    expect(JSON.stringify(reports)).not.toContain(error.constraint);
  });
});
