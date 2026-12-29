/** @vitest-environment jsdom */

import { stubNavigationHistory } from '@daoyuan/config/testing/next-navigation';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { translate, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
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

function renderChrome({ editable = false, locale = 'en' }: { editable?: boolean; locale?: Locale } = {}) {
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
    { wrapper: ({ children }) => <LocaleProvider initialLocale={locale} localeAddress="/workshop">{children}</LocaleProvider> },
  );
}

async function openEditorMenu(locale: Locale = 'en') {
  fireEvent.pointerDown(
    screen.getByRole('button', { name: translate(uiMessages, locale, 'openSettings') }),
    { button: 0, ctrlKey: false },
  );
  return screen.findByRole('menu');
}

function holdNextSave() {
  let finish!: () => void;
  mockSave.mockImplementationOnce(() => new Promise((resolve) => {
    finish = () => resolve({ revision: 2, changed: true });
  }));
  return () => act(async () => finish());
}

describe('DraftEditorMobileChrome', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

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

  it('returns to the filtered creation center in the editor language after saving', async () => {
    const editor = '/workshop/zh/drafts/draft-1/basic';
    const go = stubNavigationHistory([
      '/workshop/zh/dashboard?query=sect&offset=40',
      '/workshop/zh/drafts/draft-1/entries',
      editor,
    ]);
    const finishSave = holdNextSave();
    mockUsePathname.mockReturnValue(editor);
    renderChrome({ editable: true, locale: 'zh' });

    fireEvent.click(screen.getByRole('button', { name: 'Modify draft' }));
    const menu = await openEditorMenu('zh');
    fireEvent.click(within(menu).getByRole('menuitem', {
      name: translate(messages, 'zh', 'drafteditormobilechrome.returnToCreationCenter'),
    }));

    await waitFor(() => expect(mockSave).toHaveBeenCalledWith({ text: 'changed' }, 1));
    expect(go).not.toHaveBeenCalled();
    await finishSave();
    await waitFor(() => expect(go).toHaveBeenCalledWith(-2));
    expect(mockPush).not.toHaveBeenCalled();
  });

  it.each([
    ['the creation center', backToDashboard, '/workshop/dashboard'],
    ['README', readme, '/workshop/drafts/draft-1/readme'],
  ])('saves pending edits before navigating to %s', async (_destinationName, label, destination) => {
    const finishSave = holdNextSave();
    renderChrome({ editable: true });

    fireEvent.click(screen.getByRole('button', { name: 'Modify draft' }));
    const menu = await openEditorMenu();
    fireEvent.click(within(menu).getByRole('menuitem', { name: label() }));

    await waitFor(() => expect(mockSave).toHaveBeenCalledOnce());
    expect(mockPush).not.toHaveBeenCalled();

    await finishSave();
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
