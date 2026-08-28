import { describe, expect, it } from 'vitest';

import { WorkshopMutationOutcomeUnknownError } from '@/platform/mutation-outcome';

import {
  projectWorkshopPublicationHttpError,
  workshopPublicationHttpError,
  workshopPublicationHttpErrorSchemaV1,
} from './http';

describe('Workshop publication HTTP errors', () => {
  it('marks preflight failures as definitive', async () => {
    const response = workshopPublicationHttpError('INVALID_REQUEST');

    expect(response.status).toBe(400);
    expect(workshopPublicationHttpErrorSchemaV1.parse(await response.json()))
      .toMatchObject({ data: { outcomeUnknown: false } });
  });

  it('projects a committed mutation wrapper as an unknown outcome', async () => {
    const outcome = projectWorkshopPublicationHttpError(
      new WorkshopMutationOutcomeUnknownError(new Error('private detail')),
    );

    expect(outcome.status).toBe(503);
    expect(workshopPublicationHttpErrorSchemaV1.parse(
      await outcome.response.json(),
    )).toMatchObject({
      data: { code: 'SERVICE_UNAVAILABLE', outcomeUnknown: true },
    });
  });
});
