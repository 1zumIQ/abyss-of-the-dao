import { describe, expect, it } from 'vitest';

import { publicationError } from '@daoyuan/publication/server/publication-error';

import { projectWorkshopPublicationHttpError } from './http';

describe('Workshop publication HTTP errors', () => {
  it.each([
    ['PUBLICATION_INFRASTRUCTURE_FAILED', 'infrastructure', 'read_status'],
    ['PUBLICATION_INPUT_INVALID', 'source_integrity', 'decode_status'],
    ['PUBLICATION_INPUT_INVALID', 'source_integrity', 'project_status'],
  ] as const)('reports %s at %s/%s without exposing diagnostics in the HTTP body', async (code, classification, phase) => {
    const outcome = projectWorkshopPublicationHttpError(publicationError(code, {
      classification, retryable: classification === 'infrastructure',
    }, { phase, cause: new Error('private database credentials') }));
    expect(outcome.errorProjection).toMatchObject({ code, classification, phase });
    expect(outcome.status).toBe(503);
    const body = await outcome.response.json();
    expect(body).toMatchObject({ data: { code: 'SERVICE_UNAVAILABLE', outcomeUnknown: false } });
    expect(JSON.stringify(body)).not.toContain('private database credentials');
    expect(JSON.stringify(body)).not.toContain(phase);
  });
});
