/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { workshopDataMismatch } from '@daoyuan/workshop-client/data';
import { reviewDataKeys } from '@daoyuan/review/ui/data/keys';
import { reviewPublicationApiPath } from '@daoyuan/review/ui/routes';
import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import useSWR, { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { messages } from './messages';
import { PublicationRecovery } from './publication-recovery';
import { PublicationRetry } from './publication-retry';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => (
  translate(messages, 'en', key, parameters)
);
const shell = (key: keyof typeof workshopShellMessages.en, parameters?: MessageParameters) => (
  translate(workshopShellMessages, 'en', key, parameters)
);

const releasePublicationId = '01890d57-02d8-7cc1-98a1-123456789a03';
const attemptsPath = `/workshop/api/review/publications/${releasePublicationId}/attempts`;
const targetLabel = `mod:pub.snow@1.2.3（发布 ${releasePublicationId}）`;

type Reply = Readonly<{ status: number; body: unknown }> | 'network-failure';

const accepted: Reply = {
  status: 200,
  body: {
    schemaVersion: 1,
    data: { releasePublicationId, attemptId: '01890d57-02d8-7cc1-98a1-123456789a04', changed: true },
  },
};

/**
 * The retry endpoint as the browser reaches it, answering each POST from a queue. While
 * unavailable, the publication read answers 503.
 */
function createRetryApi() {
  const replies: Reply[] = [];
  const posts: { clientRequestId: string; body: Record<string, unknown> }[] = [];
  let publicationReadable = true;
  const fetchStub = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const path = new URL(href, window.location.origin).pathname;
    if (path === reviewPublicationApiPath(releasePublicationId) && !publicationReadable) {
      return new Response(JSON.stringify({
        schemaVersion: 1,
        data: { code: 'REVIEW_INFRASTRUCTURE_FAILED', message: 'GET unavailable' },
      }), { status: 503 });
    }
    if (init?.method !== 'POST' || path !== attemptsPath) {
      return new Response(JSON.stringify({ schemaVersion: 1, data: { items: [], nextCursor: null } }), { status: 200 });
    }
    const body = JSON.parse(String(init.body)) as { data: { clientRequestId: string } };
    posts.push({ clientRequestId: body.data.clientRequestId, body });
    const reply = replies.shift() ?? accepted;
    if (reply === 'network-failure') throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify(reply.body), {
      status: reply.status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  return {
    fetch: fetchStub,
    posts,
    reply: (...next: Reply[]) => replies.push(...next),
    setPublicationReadable: (readable: boolean) => { publicationReadable = readable; },
  };
}

/** A mounted view of the publication, which reads it through the same cache key as its page. */
function PublicationView() {
  const { data } = useSWR(reviewDataKeys.publication(releasePublicationId), async () => {
    const response = await fetch(reviewPublicationApiPath(releasePublicationId));
    if (!response.ok) throw workshopDataMismatch('Publication unavailable', { subsystem: 'review', operation: 'get_publication' });
    return response.json();
  });
  return data ? <p>{publicationShown}</p> : null;
}

const publicationShown = 'Publication shown';

let api: ReturnType<typeof createRetryApi>;

beforeEach(() => {
  api = createRetryApi();
  vi.stubGlobal('fetch', api.fetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderRetry(
  props: Partial<Parameters<typeof PublicationRetry>[0]> = {},
  options: Readonly<{ withPublicationView?: boolean }> = {},
) {
  const cache = new Map();
  const element = (next: Partial<Parameters<typeof PublicationRetry>[0]>) => (
    <SWRConfig value={{ provider: () => cache, dedupingInterval: 0, shouldRetryOnError: false }}>
      {options.withPublicationView ? <PublicationView /> : null}
      <PublicationRetry releasePublicationId={releasePublicationId} targetLabel={targetLabel} {...next} />
    </SWRConfig>
  );
  const view = render(element(props));
  return { ...view, rerenderWith: (next: Partial<Parameters<typeof PublicationRetry>[0]>) => view.rerender(element(next)) };
}

/** Renders the retry beside a shown publication whose next read fails. */
async function renderOverUnreadablePublication() {
  renderRetry({}, { withPublicationView: true });
  expect(await screen.findByText(publicationShown)).toBeVisible();
  api.setPublicationReadable(false);
}

const retryButton = () => screen.getByRole('button', { name: t('publicationretry.retryPublication') });
const confirmDialogName = t('publicationretryconfirmationpolicy.registerANewPublicationRetry');

function confirmRetry() {
  fireEvent.click(retryButton());
  fireEvent.click(screen.getByRole('button', { name: t('publicationretryconfirmationpolicy.confirmPublicationRetry') }));
}

async function scheduled(): Promise<HTMLElement> {
  return screen.findByRole('button', { name: t('publicationretry.publicationRetryRegistered') });
}

describe('PublicationRetry command outcome', () => {
  it('registers the retry by request ID only and refreshes the containing page', async () => {
    const onProjectionRefresh = vi.fn(async () => undefined);
    renderRetry({ onProjectionRefresh });

    confirmRetry();

    await waitFor(() => expect(onProjectionRefresh).toHaveBeenCalledOnce());
    expect(api.posts).toHaveLength(1);
    expect(api.posts[0]!.body).toEqual({ schemaVersion: 1, data: { clientRequestId: api.posts[0]!.clientRequestId } });
    expect(api.posts[0]!.clientRequestId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u);
  });

  it('never presents or resubmits a committed retry when the shown publication fails to reload', async () => {
    await renderOverUnreadablePublication();

    confirmRetry();

    const committedMessage = t('publicationretry.retryRegisteredPublicationContinuesFromCurrentProgress');
    expect(await screen.findByText(t('publicationretry.theLatestStateCouldNotBeLoadedReloadOnly', { value1: committedMessage })))
      .toBeVisible();
    const committed = await scheduled();
    expect(committed).toBeDisabled();
    fireEvent.click(committed);
    expect(api.posts).toHaveLength(1);
  });

  it('reloads the status of a committed retry without resubmitting it', async () => {
    await renderOverUnreadablePublication();
    confirmRetry();
    const reload = await screen.findByRole('button', { name: t('publicationretry.reloadPublicationStatus') });
    api.setPublicationReadable(true);

    fireEvent.click(reload);

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: t('publicationretry.reloadPublicationStatus') })).not.toBeInTheDocument();
    });
    expect(screen.getByText(t('publicationretry.publicationRetryRegisteredLatestStateReloaded'))).toBeVisible();
    expect(api.posts).toHaveLength(1);
  });

  it('reuses the request ID only while the command outcome is unknown', async () => {
    api.reply('network-failure');
    renderRetry();

    confirmRetry();
    expect(await screen.findByText(shell('mutationfailure.networkUnconfirmed'))).toBeVisible();
    confirmRetry();
    expect(await scheduled()).toBeDisabled();

    expect(api.posts).toHaveLength(2);
    expect(api.posts[1]!.clientRequestId).toBe(api.posts[0]!.clientRequestId);
  });

  it('rotates the request ID after a definitive failed command', async () => {
    api.reply({
      status: 409,
      body: { schemaVersion: 1, data: { code: 'PUBLICATION_NOT_RETRYABLE', message: 'Private detail' } },
    });
    renderRetry();

    confirmRetry();
    expect(await screen.findByText(t('publicationretry.theCurrentStatusDoesNotAllowRetries'))).toBeVisible();
    confirmRetry();
    expect(await scheduled()).toBeDisabled();

    expect(api.posts).toHaveLength(2);
    expect(api.posts[1]!.clientRequestId).not.toBe(api.posts[0]!.clientRequestId);
  });

  it('names the target in the confirmation, and cancelling registers nothing and restores focus', async () => {
    renderRetry();
    const trigger = retryButton();
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: confirmDialogName });
    expect(dialog).toHaveAccessibleDescription(
      expect.stringContaining(shell('highriskconfirmationdescription.target', { value1: targetLabel })),
    );
    fireEvent.click(screen.getByRole('button', { name: shell('confirmdialog.cancel') }));

    await waitFor(() => expect(trigger).toHaveFocus());
    expect(api.posts).toHaveLength(0);
  });

  it('closes a prepared retry when its projection becomes stale, and does not reopen it', async () => {
    const view = renderRetry();
    fireEvent.click(retryButton());
    expect(screen.getByRole('dialog', { name: confirmDialogName })).toBeVisible();

    view.rerenderWith({ disabled: true });

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: confirmDialogName })).not.toBeInTheDocument();
    });
    expect(retryButton()).toBeDisabled();
    view.rerenderWith({});
    expect(screen.queryByRole('dialog', { name: confirmDialogName })).not.toBeInTheDocument();
    expect(api.posts).toHaveLength(0);
  });
});

describe('PublicationRecovery command outcome', () => {
  const terminalAttemptId = '01890d57-02d8-7cc1-98a1-123456789a05';
  const restartButton = () => screen.getByRole('button', { name: t('publicationrecovery.restartPublication') });
  const restartDialogName = t('publicationrecoveryconfirmationpolicy.restartAfterAPermanentFailure');

  function renderRecovery(options: Readonly<{ withPublicationView?: boolean }> = {}) {
    const cache = new Map();
    const element = (disabled: boolean) => (
      <SWRConfig value={{ provider: () => cache, dedupingInterval: 0, shouldRetryOnError: false }}>
        {options.withPublicationView ? <PublicationView /> : null}
        <PublicationRecovery
          disabled={disabled}
          releasePublicationId={releasePublicationId}
          targetLabel={targetLabel}
          terminalAttemptId={terminalAttemptId}
        />
      </SWRConfig>
    );
    const view = render(element(false));
    return { setDisabled: (disabled: boolean) => view.rerender(element(disabled)) };
  }

  it('says the shown publication is stale when it fails to reload, and reloads it on request', async () => {
    renderRecovery({ withPublicationView: true });
    expect(await screen.findByText(publicationShown)).toBeVisible();
    api.setPublicationReadable(false);

    fireEvent.click(restartButton());
    fireEvent.click(screen.getByRole('button', { name: t('publicationrecoveryconfirmationpolicy.confirmRestart') }));

    const committedMessage = t('publicationrecovery.publicationRunsAgainFromTheApprovedVersion');
    expect(await screen.findByText(t('publicationrecovery.theLatestStateCouldNotBeLoadedReloadOnly', { value1: committedMessage })))
      .toBeVisible();
    api.setPublicationReadable(true);
    fireEvent.click(screen.getByRole('button', { name: t('publicationretry.reloadPublicationStatus') }));
    expect(await screen.findByText(t('publicationrecovery.publicationRestartedLatestStateReloaded'))).toBeVisible();
    expect(api.posts.map(({ body }) => body)).toEqual([{
      schemaVersion: 1,
      data: { clientRequestId: api.posts[0]!.clientRequestId, terminalAttemptId },
    }]);
  });

  it('closes a prepared restart when it becomes disabled, and does not reopen it', async () => {
    const view = renderRecovery();
    fireEvent.click(restartButton());
    expect(screen.getByRole('dialog', { name: restartDialogName })).toBeVisible();

    view.setDisabled(true);
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: restartDialogName })).not.toBeInTheDocument();
    });
    view.setDisabled(false);

    expect(restartButton()).toBeEnabled();
    expect(screen.queryByRole('dialog', { name: restartDialogName })).not.toBeInTheDocument();
    expect(api.posts).toHaveLength(0);
  });
});
