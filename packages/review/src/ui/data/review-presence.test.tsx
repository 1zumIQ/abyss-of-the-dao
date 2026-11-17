/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { messages } from './messages';
import { ReviewPresenceNotice, useReviewSubmissionPresence } from './review-presence';

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const presencePath = `/workshop/api/review/submissions/${submissionId}/presence`;

function Presence({ active }: Readonly<{ active: boolean }>) {
  return <ReviewPresenceNotice others={useReviewSubmissionPresence(submissionId, active)} />;
}

function presenceResponse(others: readonly unknown[]) {
  return new Response(JSON.stringify({ schemaVersion: 1, data: { others } }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('review submission presence', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('warns about another reviewer, renews every 30 seconds and leaves on close', async () => {
    fetchMock.mockImplementation(async (_input, init) => (init?.method === 'PUT'
      ? presenceResponse([{ publisherId: `pub_v1_${'c'.repeat(32)}`, displayName: '墨轩', username: 'moxuan' }])
      : new Response(null, { status: 204 })));

    const view = render(<Presence active />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByRole('status')).toHaveTextContent(
      translate(messages, 'en', 'reviewpresence.oneOtherReviewer', { names: '墨轩 @moxuan' }),
    );
    expect(fetchMock).toHaveBeenCalledWith(presencePath, expect.objectContaining({ method: 'PUT' }));

    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(2);

    view.unmount();
    expect(fetchMock).toHaveBeenLastCalledWith(
      presencePath,
      expect.objectContaining({ method: 'DELETE', keepalive: true }),
    );
  });

  it('sends nothing and shows nothing for a decided submission', async () => {
    render(<Presence active={false} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
