/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { messages } from '../messages';

const navigation = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => navigation }));

import { CharacterCreateForm } from './CharacterCreateForm';

const t = (key: keyof typeof messages.en) => translate(messages, 'en', key);
const draftId = '01890d57-02d8-7cc1-98a1-123456789a01';
const uuidV7Pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

/** In-memory character creation endpoint; a lost response never reaches the browser. */
function createCharacterServer() {
  const requests: unknown[] = [];
  let loseResponses = false;
  const fetchStub = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) !== '/workshop/api/authoring/characters') throw new Error(`Unhandled request ${String(input)}`);
    requests.push(JSON.parse(String(init?.body)));
    if (loseResponses) throw new TypeError('response lost');
    return Response.json({ schemaVersion: 1, data: {
      packageRecordId: '01890d57-02d8-7cc1-98a1-123456789a02',
      packageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.xiaoxue',
      workItemId: '01890d57-02d8-7cc1-98a1-123456789a03',
      draftId,
      revision: 0,
    } });
  });
  return { fetch: fetchStub, requests, loseResponses() { loseResponses = true; } };
}

let server: ReturnType<typeof createCharacterServer>;
const nameInput = () => screen.getByRole('textbox', { name: t('charactercreateform.characterName') });
const createButton = () => screen.getByRole('button', { name: t('charactercreateform.startCreating') });

beforeEach(() => {
  navigation.push.mockReset();
  server = createCharacterServer();
  vi.stubGlobal('fetch', server.fetch);
});

afterEach(() => vi.unstubAllGlobals());

describe('quick character creation', () => {
  it('opens associated validation details from the input without submitting', async () => {
    render(<CharacterCreateForm />);
    const label = t('charactercreateform.characterName');

    fireEvent.change(nameInput(), { target: { value: '小_雪' } });
    fireEvent.blur(nameInput());
    expect(nameInput()).toHaveAccessibleDescription();
    fireEvent.click(screen.getByRole('button', { name: translate(uiMessages, 'en', 'viewFeedback', { label, tone: translate(uiMessages, 'en', 'error') }) }));

    expect(await screen.findByRole('dialog', { name: translate(uiMessages, 'en', 'feedbackDetails', { label, tone: translate(uiMessages, 'en', 'error') }) })).toBeVisible();
    expect(server.requests).toEqual([]);
  });

  it('asks only for the character name', () => {
    render(<CharacterCreateForm />);

    expect(screen.getAllByRole('textbox')).toEqual([nameInput()]);
  });

  it('creates the character and opens its draft', async () => {
    render(<CharacterCreateForm />);

    fireEvent.change(nameInput(), { target: { value: '小雪' } });
    fireEvent.click(createButton());

    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith(`/workshop/drafts/${draftId}/basic`));
    expect(server.requests).toEqual([{
      schemaVersion: 1,
      data: { characterName: '小雪', clientRequestId: expect.stringMatching(uuidV7Pattern) },
    }]);
  });

  it('keeps the same creation intent after a lost response', async () => {
    server.loseResponses();
    render(<CharacterCreateForm />);
    fireEvent.change(nameInput(), { target: { value: '小雪' } });
    fireEvent.click(createButton());
    await screen.findByRole('alert');

    fireEvent.click(createButton());

    await waitFor(() => expect(server.requests).toHaveLength(2));
    expect(server.requests[0]).toMatchObject({ data: { characterName: '小雪', clientRequestId: expect.stringMatching(uuidV7Pattern) } });
    expect(server.requests[1]).toEqual(server.requests[0]);
  });

  it('blocks creation when the required character name is empty', () => {
    render(<CharacterCreateForm />);

    fireEvent.click(createButton());

    expect(nameInput()).toHaveAttribute('aria-invalid', 'true');
    expect(server.requests).toEqual([]);
  });
});
