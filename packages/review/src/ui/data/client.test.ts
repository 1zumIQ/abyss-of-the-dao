import { afterEach, describe, expect, it, vi } from 'vitest';

import { getReviewSubmission } from './client';

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const pathname = `/workshop/api/review/submissions/${submissionId}`;

function failure(status: number, code: string): Response {
  return Response.json({ schemaVersion: 1, data: { code, message: code } }, { status });
}

afterEach(() => vi.unstubAllGlobals());

describe('review detail requests', () => {
  it.each([
    [400, 'INVALID_REQUEST'],
    [403, 'FORBIDDEN'],
  ])('surfaces %s %s without retrying the legacy URL', async (status, code) => {
    const fetch = vi.fn().mockResolvedValue(failure(status, code));
    vi.stubGlobal('fetch', fetch);

    await expect(getReviewSubmission(submissionId, { includeInitialSections: true }))
      .rejects.toMatchObject({ status, code });
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith(`${pathname}?include=initial-sections`, expect.anything());
  });

});
