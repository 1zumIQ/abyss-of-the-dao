/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';
import {
  MobileShell,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';

import {
  DraftEditorProvider,
  DraftRevisionConflictError,
  useDraftSection,
} from '../state';
import { DraftMutationRequestError } from '../failures';
import { messages as authoringMessages } from '../messages';
import { DraftEditorMobileChrome } from './DraftEditorMobileChrome';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => (
  translate(messages, 'en', key, parameters)
);
const authoring = (key: keyof typeof authoringMessages.en) => translate(authoringMessages, 'en', key);
const currentBasic = () => t('drafteditormobilechrome.currentSection', { value1: authoring('route.basic') });
const readme = () => authoring('route.readme');
const backToDashboard = () => t('drafteditormobilechrome.returnToCreationCenter');

const mockUsePathname = vi.hoisted(
  () => vi.fn(() => '/workshop/drafts/draft-1/basic'),
);
const mockPrefetch = vi.hoisted(() => vi.fn());
const mockPush = vi.hoisted(() => vi.fn());
const mockSave = vi.hoisted(() => vi.fn(
  async (_value: Readonly<{ text: string }>, _revision: number) => ({
    revision: 2,
    changed: true,
  }),
));

vi.mock('next/navigation', () => ({
  usePathname: () => mockUsePathname(),
  useRouter: () => ({ prefetch: mockPrefetch, push: mockPush }),
}));

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

function EditableSectionProbe() {
  const controller = useDraftSection('basic', {
    revision: 1,
    value: { text: 'initial' },
  }, {
    load: async () => ({ revision: 1, value: { text: 'initial' } }),
    save: mockSave,
  });

  return (
    <button
      type="button"
      onClick={() => controller.update({ text: 'changed' })}
    >
      {"Modify draft"}</button>
  );
}

function renderChrome({ editable = false }: { editable?: boolean } = {}) {
  return render(
    <DraftEditorProvider draftId="draft-1" revision={1}>
      <MobileShell
        tabs={[]}
        brand="DaoYuan Workshop"
        title="Creation center"
        linkComponent={TestLink}
      >
        <DraftEditorMobileChrome
          draftId="draft-1"
          title="勇敢妞妞"
        />
        {editable ? <EditableSectionProbe /> : null}
      </MobileShell>
    </DraftEditorProvider>,
  );
}

async function openEditorMenu() {
  fireEvent.pointerDown(
    screen.getByRole('button', { name: translate(uiMessages, 'en', 'openSettings') }),
    { button: 0, ctrlKey: false },
  );
  return screen.findByRole('menu');
}

describe('DraftEditorMobileChrome', () => {
  beforeEach(() => {
    mockUsePathname.mockReturnValue('/workshop/drafts/draft-1/basic');
    mockPrefetch.mockClear();
    mockPush.mockClear();
    mockSave.mockReset();
    mockSave.mockResolvedValue({ revision: 2, changed: true });
  });

  it('shows the draft title in the bar', async () => {
    renderChrome();

    expect(await screen.findByRole('heading', { name: /勇敢妞妞/ })).toBeInTheDocument();
  });

  it('marks the current section in the editor menu', async () => {
    renderChrome();

    const menu = await openEditorMenu();
    expect(within(menu).getByRole('menuitem', { name: currentBasic() })).toBeInTheDocument();
  });

  it('navigates to a chosen editor section', async () => {
    renderChrome();

    const menu = await openEditorMenu();
    fireEvent.click(within(menu).getByRole('menuitem', { name: readme() }));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/workshop/drafts/draft-1/readme'));
  });

  it.each([
    ['the creation center', backToDashboard, '/workshop/dashboard'],
    ['README', readme, '/workshop/drafts/draft-1/readme'],
  ])('saves pending edits before navigating to %s', async (_destinationName, label, destination) => {
    let finishSave: ((result: { revision: number; changed: boolean }) => void) | undefined;
    mockSave.mockImplementationOnce(() => new Promise((resolve) => {
      finishSave = resolve;
    }));
    renderChrome({ editable: true });

    fireEvent.click(screen.getByRole('button', { name: 'Modify draft' }));
    const menu = await openEditorMenu();
    fireEvent.click(within(menu).getByRole('menuitem', { name: label() }));

    await waitFor(() => expect(mockSave).toHaveBeenCalledOnce());
    expect(mockPush).not.toHaveBeenCalled();

    await act(async () => finishSave?.({ revision: 2, changed: true }));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(destination));
  });

  describe('when saving finds a revision conflict', () => {
    async function leaveWithConflict() {
      mockSave.mockRejectedValueOnce(new DraftRevisionConflictError());
      renderChrome({ editable: true });
      fireEvent.click(screen.getByRole('button', { name: 'Modify draft' }));
      const menu = await openEditorMenu();
      fireEvent.click(within(menu).getByRole('menuitem', { name: backToDashboard() }));
      await waitFor(() => expect(mockSave).toHaveBeenCalledOnce());
      await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    }

    it('keeps the conflicted draft in place', async () => {
      await leaveWithConflict();

      expect(mockPush).not.toHaveBeenCalledWith('/workshop/dashboard');
    });

    it('explains the version conflict on the next attempt to leave', async () => {
      await leaveWithConflict();

      const retryMenu = await openEditorMenu();
      fireEvent.click(within(retryMenu).getByRole('menuitem', { name: backToDashboard() }));

      expect(await screen.findByRole('dialog', { name: authoring('drafteditorprovider.versionConflict') })).toBeVisible();
    });
  });

  describe('when saving fails', () => {
    async function navigateWithFailedSave() {
      mockSave.mockRejectedValueOnce(new DraftMutationRequestError('save unavailable'));
      renderChrome({ editable: true });
      fireEvent.click(screen.getByRole('button', { name: 'Modify draft' }));
      const menu = await openEditorMenu();
      fireEvent.click(within(menu).getByRole('menuitem', { name: readme() }));
      await waitFor(() => expect(mockSave).toHaveBeenCalledOnce());
      await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    }

    it('keeps the current section in place', async () => {
      await navigateWithFailedSave();

      expect(mockPush).not.toHaveBeenCalled();
      const retryMenu = await openEditorMenu();
      expect(within(retryMenu).getByRole('menuitem', { name: currentBasic() })).toBeVisible();
    });

    it('retries the save on the next navigation, then navigates', async () => {
      await navigateWithFailedSave();

      const retryMenu = await openEditorMenu();
      fireEvent.click(within(retryMenu).getByRole('menuitem', { name: readme() }));

      await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/workshop/drafts/draft-1/readme'));
      expect(mockSave).toHaveBeenLastCalledWith({ text: 'changed' }, 1);
    });
  });
});
