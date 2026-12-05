/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopPublicationStatusDataV1 } from '@daoyuan/publication/domain/browser-transport';

import {
  reviewClientMessages as clientMessages,
} from '@daoyuan/review/testing/messages';

import { messages } from './messages';
import { PublicationData } from './PublicationData';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => (
  translate(messages, 'en', key, parameters)
);
const tc = (key: keyof typeof clientMessages.en, parameters?: MessageParameters) => (
  translate(clientMessages, 'en', key, parameters)
);

vi.mock('next/navigation', () => ({
  notFound: vi.fn(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

const releasePublicationId = '01890d57-02d8-7cc1-98a1-123456789a01';
const firstAttemptId = '01890d57-02d8-7cc1-98a1-123456789a02';
const nextAttemptId = '01890d57-02d8-7cc1-98a1-123456789a03';
const publicationPath = `/workshop/api/review/publications/${releasePublicationId}`;
const attemptsPath = `${publicationPath}/attempts`;
const uuidV7Pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

const failedAttempt = {
  attemptId: firstAttemptId,
  reason: 'initial',
  status: 'failed',
  createdAt: '2026-08-20T01:00:00.000Z',
  startedAt: '2026-08-20T01:00:01.000Z',
  finishedAt: '2026-08-20T01:01:00.000Z',
  failure: {
    code: 'PUBLICATION_INFRASTRUCTURE_UNAVAILABLE',
    classification: 'infrastructure',
    retryable: true,
    safeMessage: 'Publication infrastructure is unavailable',
  },
} satisfies WorkshopPublicationStatusDataV1['attempts'][number];

function failedPublication(
  attempts: WorkshopPublicationStatusDataV1['attempts'] = [failedAttempt],
): WorkshopPublicationStatusDataV1 {
  return {
    releasePublicationId,
    packageId: `mod:pub_v1_${'a'.repeat(32)}.snow`,
    version: '1.0.0',
    status: 'failed',
    canRetry: true,
    releaseId: null,
    attemptCount: attempts.length,
    attempts,
    createdAt: failedAttempt.createdAt,
    updatedAt: attempts.at(-1)!.finishedAt!,
  };
}

type Reply = Readonly<{ status: number; body?: unknown }> | 'pending';

/** The publication API as the browser reaches it: the publication read and the retry command. */
function createPublicationApi() {
  let publication: Reply = { status: 200, body: { schemaVersion: 1, data: failedPublication() } };
  const requests: { method: string; path: string; body: unknown }[] = [];
  const fetchStub = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const path = new URL(href, window.location.origin).pathname;
    const method = init?.method ?? 'GET';
    requests.push({ method, path, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined });
    const reply: Reply = method === 'POST' && path === attemptsPath
      ? { status: 200, body: { schemaVersion: 1, data: { releasePublicationId, attemptId: nextAttemptId, changed: true } } }
      : path === publicationPath ? publication : { status: 200, body: { schemaVersion: 1, data: { items: [], nextCursor: null } } };
    if (reply === 'pending') return new Promise<Response>(() => undefined);
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'Content-Type': 'application/json' } });
  });
  return {
    fetch: fetchStub,
    requests,
    retries: () => requests.filter(({ method, path }) => method === 'POST' && path === attemptsPath),
    reads: () => requests.filter(({ method, path }) => method === 'GET' && path === publicationPath),
    setPublication(reply: Reply) { publication = reply; },
  };
}

let api: ReturnType<typeof createPublicationApi>;

beforeEach(() => {
  api = createPublicationApi();
  vi.stubGlobal('fetch', api.fetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderPublication() {
  return render(
    <SWRConfig value={{
      provider: () => new Map(),
      dedupingInterval: 0,
      focusThrottleInterval: 0,
      shouldRetryOnError: false,
    }}>
      <PublicationData releasePublicationId={releasePublicationId} />
    </SWRConfig>,
  );
}

async function retryOnce(): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: tc('publicationretry.retryPublication') }));
  fireEvent.click(screen.getByRole('button', {
    name: tc('publicationretryconfirmationpolicy.confirmPublicationRetry'),
  }));
  expect(await screen.findByRole('button', { name: tc('publicationretry.publicationRetryRegistered') }))
    .toBeDisabled();
}

describe('PublicationData frame', () => {
  it('keeps a missing publication record inside the review frame with a way back to the desk', async () => {
    api.setPublication({
      status: 404,
      body: { schemaVersion: 1, data: { code: 'PUBLICATION_NOT_FOUND', message: 'Private detail' } },
    });

    renderPublication();

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByRole('heading', { name: t('reviewpublicationdata.thisPublicationRecordCouldNotBeFound') }))
      .toBeVisible();
    expect(within(alert).getByRole('link', { name: t('reviewframe.backToTheReviewDesk') }))
      .toHaveAttribute('href', '/workshop/review');
    // The breadcrumb landmark is named by the administration frame's catalog, which its package keeps private.
    expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' }))
      .getByRole('link', { name: t('reviewframe.reviewDesk') })).toHaveAttribute('href', '/workshop/review');
  });

  it('loads the record in one status inside the review frame', () => {
    api.setPublication('pending');

    renderPublication();

    expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' }))
      .getByRole('link', { name: t('reviewframe.reviewDesk') })).toHaveAttribute('href', '/workshop/review');
    expect(screen.getByRole('status', { name: t('reviewpublicationdata.loadingPublicationStatus') }))
      .toBeInTheDocument();
    expect(screen.getAllByRole('heading')).toHaveLength(1);
  });
});

describe('PublicationData retry', () => {
  it('registers a retry with a fresh request ID and reloads the record', async () => {
    renderPublication();

    await retryOnce();

    expect(api.retries()).toHaveLength(1);
    expect(api.retries()[0]!.body).toMatchObject({
      schemaVersion: 1,
      data: { clientRequestId: expect.stringMatching(uuidV7Pattern) },
    });
    await waitFor(() => expect(api.reads()).toHaveLength(2));
  });

  it('keeps the retry scheduled while the record shows no new attempt', async () => {
    renderPublication();
    await retryOnce();
    await waitFor(() => expect(api.reads()).toHaveLength(2));

    act(() => { window.dispatchEvent(new Event('focus')); });

    await waitFor(() => expect(api.reads()).toHaveLength(3));
    expect(screen.getByRole('button', { name: tc('publicationretry.publicationRetryRegistered') })).toBeDisabled();
  });

  it('offers another retry with a new request ID once the record shows a new attempt', async () => {
    renderPublication();
    await retryOnce();
    api.setPublication({
      status: 200,
      body: {
        schemaVersion: 1,
        data: failedPublication([
          failedAttempt,
          {
            ...failedAttempt,
            attemptId: nextAttemptId,
            reason: 'manual_retry',
            createdAt: '2026-08-20T01:02:00.000Z',
            startedAt: '2026-08-20T01:02:01.000Z',
            finishedAt: '2026-08-20T01:03:00.000Z',
          },
        ]),
      },
    });

    act(() => { window.dispatchEvent(new Event('focus')); });
    await retryOnce();

    const [first, second] = api.retries().map(({ body }) => (
      (body as { data: { clientRequestId: string } }).data.clientRequestId
    ));
    expect(second).toMatch(uuidV7Pattern);
    expect(second).not.toBe(first);
  });
});

describe('PublicationData terminal recovery', () => {
  const terminalAttempt = {
    ...failedAttempt,
    failure: {
      code: 'PUBLICATION_OBJECT_IDENTITY_CONFLICT',
      classification: 'object_verification',
      retryable: false,
      safeMessage: 'A publication object failed immutable identity verification',
    },
  } satisfies WorkshopPublicationStatusDataV1['attempts'][number];

  it('restarts the terminal attempt it shows instead of offering Retry', async () => {
    api.setPublication({
      status: 200,
      body: { schemaVersion: 1, data: { ...failedPublication([terminalAttempt]), canRetry: false } },
    });
    renderPublication();

    fireEvent.click(await screen.findByRole('button', { name: tc('publicationrecovery.restartPublication') }));
    fireEvent.click(screen.getByRole('button', { name: tc('publicationrecoveryconfirmationpolicy.confirmRestart') }));

    expect(await screen.findByRole('button', { name: tc('publicationrecovery.publicationRestarted') }))
      .toBeDisabled();
    expect(screen.queryByRole('button', { name: tc('publicationretry.retryPublication') })).not.toBeInTheDocument();
    expect(api.retries().map(({ body }) => body)).toEqual([{
      schemaVersion: 1,
      data: { clientRequestId: expect.stringMatching(uuidV7Pattern), terminalAttemptId: firstAttemptId },
    }]);
  });
});
