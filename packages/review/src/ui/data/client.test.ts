import { afterEach, describe, expect, it, vi } from 'vitest';

import { getReviewSubmission } from './client';

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const pathname = `/workshop/api/review/submissions/${submissionId}`;

function failure(status: number, code: string): Response {
  return Response.json({ schemaVersion: 1, data: { code, message: code } }, { status });
}

afterEach(() => vi.unstubAllGlobals());

describe('review initial-section HTTP compatibility', () => {
  it('retries the existing detail URL when an older server rejects the opt-in query', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(failure(400, 'INVALID_REQUEST'))
      .mockResolvedValueOnce(failure(404, 'SUBMISSION_NOT_FOUND'));
    vi.stubGlobal('fetch', fetch);

    await expect(getReviewSubmission(submissionId, { includeInitialSections: true }))
      .rejects.toMatchObject({ status: 404, code: 'SUBMISSION_NOT_FOUND' });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      `${pathname}?include=initial-sections`, pathname,
    ]);
  });

  it('keeps authorization failures authoritative without a compatibility retry', async () => {
    const fetch = vi.fn().mockResolvedValue(failure(403, 'FORBIDDEN'));
    vi.stubGlobal('fetch', fetch);

    await expect(getReviewSubmission(submissionId, { includeInitialSections: true }))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(fetch).toHaveBeenCalledOnce();
  });
});
