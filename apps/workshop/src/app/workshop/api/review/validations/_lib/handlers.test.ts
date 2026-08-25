import { describe, expect, it, vi } from 'vitest';

import {
  WorkshopValidationProtocolSchemaVersion,
  workshopValidationRestartResponseSchemaV1,
} from '@/modules/validation/domain';

import {
  createWorkshopValidationManualRestartHttpHandler,
} from './handlers';

const ids = Object.freeze({
  source: '019b1022-8a8e-7a86-96e8-3d458ac37130',
  client: '019b1022-8a8e-7a86-96e8-3d458ac37131',
  successor: '019b1022-8a8e-7a86-96e8-3d458ac37132',
});
const origin = 'https://daoyuan.example';
const environment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  PUBLIC_SITE_ORIGIN: origin,
});

function request(): Request {
  return new Request(
    `${origin}/workshop/api/review/validations/${ids.source}/attempts`,
    {
      method: 'POST',
      headers: {
        Origin: origin,
        'Sec-Fetch-Site': 'same-origin',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        schemaVersion: WorkshopValidationProtocolSchemaVersion,
        data: {
          clientRequestId: ids.client,
        },
      }),
    },
  );
}

describe('Workshop validation manual restart HTTP handler', () => {
  it('authorizes the browser mutation boundary and returns the successor', async () => {
    const restartValidation = vi.fn(async () => ({
      value: {
        sourceValidationRunId: ids.source,
        validationRunId: ids.successor,
        action: 'successor_created' as const,
      },
      changed: true,
    }));
    const handler = createWorkshopValidationManualRestartHttpHandler({
      environment,
      getRequestService: () => ({ restartValidation }),
    });

    const response = await handler(
      request(),
      Promise.resolve({ validationRunId: ids.source }),
    );
    expect(response.status).toBe(201);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(restartValidation).toHaveBeenCalledWith(
      expect.any(Request),
      {
        validationRunId: ids.source,
        clientRequestId: ids.client,
      },
      environment,
    );
    await expect(response.json()).resolves.toEqual(
      workshopValidationRestartResponseSchemaV1.parse({
        schemaVersion: WorkshopValidationProtocolSchemaVersion,
        data: {
          sourceValidationRunId: ids.source,
          validationRunId: ids.successor,
          action: 'successor_created',
        },
      }),
    );
  });
});
