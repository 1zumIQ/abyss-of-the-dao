/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EffectRunnerProvider } from '@daoyuan/effect-kit/react';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';

import { messages } from './messages';
import { ReviewPresenceNotice, useReviewSubmissionPresence } from './review-presence';

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const presencePath = `/workshop/api/review/submissions/${submissionId}/presence`;
const moxuan = { publisherId: `pub_v1_${'c'.repeat(32)}`, displayName: '墨轩', username: 'moxuan' };
const lanting = { publisherId: `pub_v1_${'d'.repeat(32)}`, displayName: '兰亭', username: 'lanting' };
const oneOther = translate(messages, 'en', 'reviewpresence.oneOtherReviewer', { names: '墨轩 @moxuan' });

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
  const heartbeats = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT');
  let test: TestRunner;
  const renderPresence = (active: boolean) => render(
    <EffectRunnerProvider runner={test.runner}><Presence active={active} /></EffectRunnerProvider>,
  );

  beforeEach(() => {
    test = makeTestRunner();
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (_input, init) => (init?.method === 'PUT'
      ? presenceResponse([moxuan])
      : new Response(null, { status: 204 })));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(async () => {
    await test.dispose();
    vi.unstubAllGlobals();
  });

  it('warns about another reviewer, renews every 30 seconds and leaves on close', async () => {
    const view = renderPresence(true);
    expect(await screen.findByRole('status')).toHaveTextContent(oneOther);
    expect(fetchMock).toHaveBeenCalledWith(presencePath, expect.objectContaining({ method: 'PUT' }));

    await act(() => test.advance('29 seconds'));
    expect(heartbeats()).toHaveLength(1);
    await act(() => test.advance('1 second'));
    expect(heartbeats()).toHaveLength(2);

    view.unmount();
    expect(fetchMock).toHaveBeenLastCalledWith(
      presencePath,
      expect.objectContaining({ method: 'DELETE', keepalive: true }),
    );
  });

  it('sends no heartbeat while the previous one is unanswered', async () => {
    fetchMock.mockImplementationOnce(() => new Promise<Response>(() => undefined));
    renderPresence(true);

    await act(() => test.advance('30 seconds'));

    expect(heartbeats()).toHaveLength(1);
  });

  it('renews when the page regains focus 10 seconds after the last heartbeat', async () => {
    renderPresence(true);
    await screen.findByRole('status');
    fetchMock.mockImplementationOnce(async () => presenceResponse([moxuan, lanting]));
    await act(() => test.advance('10 seconds'));

    act(() => { window.dispatchEvent(new Event('focus')); });

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(
      translate(messages, 'en', 'reviewpresence.otherReviewers', { names: '墨轩 @moxuan, 兰亭 @lanting' }),
    ));
  });

  it('sends no focus heartbeat within 10 seconds of the last one', async () => {
    renderPresence(true);
    await screen.findByRole('status');
    await act(() => test.advance('9 seconds'));

    act(() => { window.dispatchEvent(new Event('focus')); });

    expect(heartbeats()).toHaveLength(1);
  });

  it('keeps the last answer and the heartbeat going when a heartbeat fails', async () => {
    renderPresence(true);
    await screen.findByRole('status');
    fetchMock
      .mockImplementationOnce(async () => new Response(null, { status: 503 }))
      .mockImplementationOnce(() => new Promise<Response>(() => undefined));

    await act(() => test.advance('30 seconds'));
    await act(() => test.advance('30 seconds'));

    // A third heartbeat goes out only once the failed second one has settled.
    expect(heartbeats()).toHaveLength(3);
    expect(screen.getByRole('status')).toHaveTextContent(oneOther);
  });

  it('sends nothing and shows nothing for a decided submission', async () => {
    renderPresence(false);
    await act(() => test.advance('30 seconds'));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
