// @vitest-environment jsdom

import { translate } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { messages } from '../messages';

const navigation = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => navigation }));

import { PackageCreateForm } from './PackageCreateForm';

const t = (key: keyof typeof messages.en) => translate(messages, 'en', key);
const viewError = (label: string) => ({
  name: translate(uiMessages, 'en', 'viewFeedback', { label, tone: translate(uiMessages, 'en', 'error') }),
});
const draftId = '019b1022-8a8e-7a86-96e8-3d458ac39004';
const failureId = '01890d57-02d8-7cc1-98a1-123456789aff';
const uuidV7Pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

type Outcome = 'created' | 'lost' | Readonly<{ status: number; code: string }>;

/** In-memory MOD creation endpoint answering each request with the next queued outcome. */
function createPackageServer() {
  const requests: string[] = [];
  const outcomes: Outcome[] = [];
  let hold: Promise<void> | null = null;
  const fetchStub = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) !== '/workshop/api/authoring/mods') throw new Error(`Unhandled request ${String(input)}`);
    requests.push(String(init?.body));
    const outcome = outcomes.length > 1 ? outcomes.shift()! : outcomes[0] ?? 'created';
    if (hold) await hold;
    if (outcome === 'lost') throw new TypeError('response lost');
    if (outcome !== 'created') {
      return Response.json(
        { schemaVersion: 1, data: { code: outcome.code, message: 'private conflict detail' } },
        { status: outcome.status, headers: { 'X-Workshop-Failure-Id': failureId } },
      );
    }
    return Response.json({ schemaVersion: 1, data: {
      packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39003',
      packageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snowpack',
      workItemId: '019b1022-8a8e-7a86-96e8-3d458ac39005',
      draftId,
      revision: 0,
    } });
  });
  return {
    fetch: fetchStub,
    /** Request bodies as sent. */
    requests,
    answer(...next: Outcome[]) { outcomes.push(...next); },
    /** Holds responses until the returned release is called. */
    hold() {
      let release!: () => void;
      hold = new Promise<void>((resolve) => { release = resolve; });
      return () => act(async () => { release(); });
    },
  };
}

let server: ReturnType<typeof createPackageServer>;
const nameInput = () => screen.getByRole('textbox', { name: t('packagecreateform.workName') });
const slugInput = () => screen.getByRole('textbox', { name: t('packagecreateform.packageId') });
const createButton = () => screen.getByRole('button', { name: t('packagecreateform.createMod') });

function fillCreateForm(displayName = '雪景增强', slug = 'snowpack') {
  fireEvent.change(nameInput(), { target: { value: displayName } });
  fireEvent.change(slugInput(), { target: { value: slug } });
}

beforeEach(() => {
  navigation.push.mockReset();
  server = createPackageServer();
  vi.stubGlobal('fetch', server.fetch);
});

afterEach(() => vi.unstubAllGlobals());

describe('PackageCreateForm', () => {
  it('sends the creation with a request identity and shows Creating… meanwhile', async () => {
    server.hold();
    render(<PackageCreateForm type="mod" />);
    fillCreateForm();

    fireEvent.click(createButton());

    expect(screen.getByRole('button', { name: t('charactercreateform.creating') })).toBeDisabled();
    await waitFor(() => expect(server.requests).toHaveLength(1));
    expect(JSON.parse(server.requests[0]!)).toEqual({
      schemaVersion: 1,
      data: { clientRequestId: expect.stringMatching(uuidV7Pattern), displayName: '雪景增强', slug: 'snowpack' },
    });
  });

  it('opens the created Draft and restores the form after navigation starts', async () => {
    render(<PackageCreateForm type="mod" />);
    fillCreateForm();

    fireEvent.click(createButton());

    await waitFor(() => {
      expect(navigation.push).toHaveBeenCalledWith(`/workshop/drafts/${draftId}/basic`);
    });
    expect(createButton()).toBeEnabled();
  });

  it('starts a new request identity after the creation input changes', async () => {
    server.answer('lost', 'created');
    render(<PackageCreateForm type="mod" />);
    fillCreateForm();
    fireEvent.click(createButton());
    await screen.findByRole('alert');

    fireEvent.change(slugInput(), { target: { value: 'snowpack_next' } });
    fireEvent.click(createButton());

    await waitFor(() => expect(server.requests).toHaveLength(2));
    const [first, changed] = server.requests.map((body) => JSON.parse(body).data.clientRequestId);
    expect(changed).not.toBe(first);
  });

  describe.each([
    [503, 'SERVICE_UNAVAILABLE', 'packagecreateform.workCreation'],
    [409, 'PACKAGE_SLUG_CONFLICT', 'packagecreateform.packageId'],
  ] as const)('after a real %s creation response', (status, code, feedbackLabel) => {
    async function failCreation() {
      server.answer({ status, code });
      render(<PackageCreateForm type="mod" />);
      fillCreateForm();
      fireEvent.click(createButton());
      return screen.findByRole('button', viewError(t(feedbackLabel)));
    }

    it('shows safe diagnostics with the failure ID and code', async () => {
      fireEvent.click(await failCreation());

      const diagnostic = await screen.findByText(new RegExp(failureId, 'u'));
      expect(diagnostic).toHaveTextContent(code);
      expect(diagnostic).not.toHaveTextContent('private conflict detail');
    });

    it('keeps the entered values and stays on the form', async () => {
      await failCreation();

      expect(nameInput()).toHaveValue('雪景增强');
      expect(slugInput()).toHaveValue('snowpack');
      expect(navigation.push).not.toHaveBeenCalled();
    });

    it('replays the identical request on retry and still offers the diagnostics', async () => {
      await failCreation();

      fireEvent.click(createButton());

      await waitFor(() => expect(server.requests).toHaveLength(2));
      expect(server.requests[1]).toBe(server.requests[0]);
      fireEvent.click(await screen.findByRole('button', viewError(t(feedbackLabel))));
      expect(await screen.findByText(new RegExp(failureId, 'u'))).toBeInTheDocument();
    });
  });

  describe('a taken package ID', () => {
    async function conflict() {
      server.answer({ status: 409, code: 'PACKAGE_SLUG_CONFLICT' });
      render(<PackageCreateForm type="mod" />);
      fillCreateForm();
      fireEvent.click(createButton());
      await screen.findByRole('button', viewError(t('packagecreateform.packageId')));
    }

    it('focuses and marks the Package ID field', async () => {
      await conflict();

      expect(slugInput()).toHaveFocus();
      expect(slugInput()).toBeInvalid();
      expect(slugInput()).toHaveAccessibleDescription();
    });

    it('clears the conflict once the Package ID changes', async () => {
      await conflict();
      fireEvent.click(screen.getByRole('button', viewError(t('packagecreateform.packageId'))));
      await screen.findByText(new RegExp(failureId, 'u'));

      fireEvent.change(slugInput(), { target: { value: 'snowpack_next' } });

      expect(screen.queryByText(new RegExp(failureId, 'u'))).not.toBeInTheDocument();
      expect(slugInput()).not.toBeInvalid();
      expect(slugInput()).not.toHaveAccessibleDescription();
    });
  });
});
