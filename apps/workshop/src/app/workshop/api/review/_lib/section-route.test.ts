import { describe, expect, it, vi } from 'vitest';

const getSubmissionSection = vi.hoisted(
  () => vi.fn<
    (
      request: Request,
      params: Promise<Readonly<{ submissionId: string }>>,
    ) => Promise<Response>
  >(),
);

vi.mock('./runtime-handlers', () => ({
  workshopReviewHttpHandlers: { getSubmissionSection },
}));

import * as sectionRoute from '../submissions/[submissionId]/section/route';

describe('Workshop review submission section route wiring', () => {
  it('forwards the exact request and params to the review adapter', async () => {
    const submissionId = '0198a111-2222-7333-8444-555555555551';
    const request = new Request(
      `https://daoyuan.example/workshop/api/review/submissions/${submissionId}/section?section=readme`,
    );
    const params = Promise.resolve({ submissionId });
    const response = Response.json({
      schemaVersion: 1,
      data: { submissionId, section: 'readme' },
    });
    getSubmissionSection.mockResolvedValueOnce(response);

    await expect(sectionRoute.GET(request, { params })).resolves.toBe(response);
    expect(getSubmissionSection).toHaveBeenCalledExactlyOnceWith(request, params);
    expect(sectionRoute.runtime).toBe('nodejs');
    expect(sectionRoute.dynamic).toBe('force-dynamic');
  });
});
