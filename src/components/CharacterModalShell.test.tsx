import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import type { VersionKey } from '../config/versions';
import type { CharacterRecord } from '../domain/character';
import { FAVORITES_STORAGE_KEY, VERSION_STORAGE_KEY } from '../domain/preferences';
import { CharacterModalShell, cleanModalRoutePath } from './CharacterModalShell';
import { UserPreferencesProvider } from './UserPreferencesProvider';

const backMock = jest.fn();
const replaceMock = jest.fn();
const pushMock = jest.fn();
const MODAL_NAVIGATION_DEPTH_STORAGE_KEY = 'daoyuan_modal_navigation_depth';
const MODAL_NAVIGATION_SESSION_STORAGE_KEY = 'daoyuan_modal_navigation_session';
const MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY = 'daoyuan_modal_navigation_pending_path';
const MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY = 'daoyuan_modal_navigation_pending_at';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ back: backMock, replace: replaceMock, push: pushMock }),
}));

const lin = {
  id: 1,
  name: '林若悠',
  aliases: ['玉灵宫圣女'],
  enabled: true,
  sourceComment: '详细人物:林若悠',
  affiliation: '玉灵宫',
  identity: '玉灵宫圣女',
  position: '',
  gender: '女',
  world: '仙界',
  realm: '玄仙初期',
  realmTier: '玄仙境',
  appearance: '',
  personality: '',
  ability: '空明幻体',
  deeds: '',
  rawText: '相关人物：乔梦玉\n- 功法/能力：空明幻体',
  image: 'fresh-lin.png',
} satisfies CharacterRecord;

const qiao = {
  ...lin,
  id: 2,
  name: '乔梦玉',
  aliases: ['阵天宗宗主'],
  rawText: '乔梦玉',
  image: '',
} satisfies CharacterRecord;

const su = {
  ...lin,
  id: 3,
  name: '苏媚',
  aliases: [],
  rawText: '苏媚',
  image: '',
} satisfies CharacterRecord;

const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
    .filter((element) => element.tabIndex >= 0);
}

function getModalFocusScopeElements(): HTMLElement[] {
  const focusScope = document.querySelector<HTMLElement>('.l-modal-wrapper');
  if (!focusScope) throw new Error('Expected modal focus scope');
  const dialog = screen.getByRole('dialog', { name: '林若悠' });

  return getFocusableElements(focusScope)
    .filter((element) => element !== dialog);
}

function currentLinPath() {
  return '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0';
}

function currentQiaoPath() {
  return '/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89';
}

function currentSuPath() {
  return '/v51/characters/%E8%8B%8F%E5%AA%9A';
}

function setModalNavigationSession(depth: number, currentPath: string) {
  window.sessionStorage.setItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY, String(depth));
  window.sessionStorage.setItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY, currentPath);
}

function setModalNavigationStackSession(depth: number, currentPath: string, pathStack: string[]) {
  window.sessionStorage.setItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY, String(depth));
  window.sessionStorage.setItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY, JSON.stringify({ currentPath, pathStack }));
}

function setModalNavigationPending(path: string, ageMs = 0) {
  window.sessionStorage.setItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY, path);
  window.sessionStorage.setItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY, String(Date.now() - ageMs));
}

function readModalNavigationSessionPath() {
  const stored = window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY);
  if (!stored) return null;
  try {
    const parsed = JSON.parse(stored) as { currentPath?: unknown };
    return typeof parsed.currentPath === 'string' ? parsed.currentPath : stored;
  } catch {
    return stored;
  }
}

function readModalNavigationPathStack() {
  const stored = window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY);
  if (!stored) return null;
  try {
    const parsed = JSON.parse(stored) as { pathStack?: unknown };
    return Array.isArray(parsed.pathStack) ? parsed.pathStack : null;
  } catch {
    return [stored];
  }
}

function mockHistoryLength(length: number) {
  const ownDescriptor = Object.getOwnPropertyDescriptor(window.history, 'length');
  Object.defineProperty(window.history, 'length', {
    configurable: true,
    get: () => length,
  });

  return () => {
    if (ownDescriptor) {
      Object.defineProperty(window.history, 'length', ownDescriptor);
      return;
    }
    Reflect.deleteProperty(window.history, 'length');
  };
}

function setViewportWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: width,
  });
  window.dispatchEvent(new Event('resize'));
}

function renderShell({
  character = lin,
  navigationCharacters = [lin, qiao],
  version = 'v51',
  initialVersion = 'v51',
}: {
  character?: CharacterRecord;
  navigationCharacters?: CharacterRecord[];
  version?: VersionKey;
  initialVersion?: VersionKey;
} = {}) {
  return render(
    <UserPreferencesProvider initialVersion={initialVersion}>
      <CharacterModalShell
        character={character}
        version={version}
        navigationCharacters={navigationCharacters}
        shareLanding={undefined}
      />
    </UserPreferencesProvider>,
  );
}

async function waitForPreferenceHydration(expectedVersion: VersionKey = 'v51') {
  await waitFor(() => {
    expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(JSON.stringify([]));
    expect(window.localStorage.getItem(VERSION_STORAGE_KEY)).toBe(JSON.stringify(expectedVersion));
  });
}

describe('CharacterModalShell', () => {
  beforeEach(() => {
    backMock.mockClear();
    replaceMock.mockClear();
    pushMock.mockClear();
    document.body.style.pointerEvents = '';
    document.body.style.overflow = '';
    document.body.style.position = '';
    document.body.style.top = '';
    document.body.style.width = '';
    window.history.replaceState({}, '', '/v51');
    window.localStorage.clear();
    window.sessionStorage.clear();
    setViewportWidth(1024);
  });

  it('renders a dialog and closes the first modal layer with router.back', async () => {
    const user = userEvent.setup();
    window.history.pushState({}, '', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    renderShell();
    await waitForPreferenceHydration();

    expect(screen.getByRole('dialog', { name: '林若悠' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '关闭详情' }));
    expect(backMock).toHaveBeenCalledTimes(1);
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('does not read persisted modal navigation depth into the initial render output', () => {
    window.history.replaceState({}, '', currentLinPath());
    setModalNavigationSession(1, currentLinPath());
    const getItemSpy = jest.spyOn(window.sessionStorage.__proto__, 'getItem');

    try {
      const markup = renderToString(
        <UserPreferencesProvider initialVersion="v51">
          <CharacterModalShell
            character={lin}
            version="v51"
            navigationCharacters={[lin, qiao]}
            shareLanding={undefined}
          />
        </UserPreferencesProvider>,
      );

      expect(markup).not.toContain('返回上一角色');
      expect(getItemSpy).not.toHaveBeenCalledWith(MODAL_NAVIGATION_DEPTH_STORAGE_KEY);
    } finally {
      getItemSpy.mockRestore();
    }
  });

  it('renders route modal actions outside the content flex layout', async () => {
    renderShell();
    await waitForPreferenceHydration();

    const dialog = screen.getByRole('dialog', { name: '林若悠' });
    const controls = dialog.querySelector('.c-character-modal__absolute-controls');
    if (!(controls instanceof HTMLElement)) {
      throw new Error('Expected route modal absolute controls');
    }
    expect(controls).toContainElement(screen.getByRole('button', { name: '分享' }));
    expect(controls).toContainElement(screen.getByRole('button', { name: '收藏 林若悠' }));
    expect(controls).toContainElement(screen.getByRole('button', { name: '关闭详情' }));
    expect(dialog.querySelector('.c-character-detail-content__actions')).not.toBeInTheDocument();
  });

  it('keeps route modal share and favorite controls available on mobile', async () => {
    renderShell();
    await waitForPreferenceHydration();

    expect(screen.getByRole('button', { name: '分享' })).not.toHaveClass('c-desktop-only');
    expect(screen.getByRole('button', { name: '收藏 林若悠' })).not.toHaveClass('c-desktop-only');
  });

  it('uses route and collapsed classes so mobile markdown is readable', async () => {
    renderShell();
    await waitForPreferenceHydration();

    expect(screen.getByRole('dialog', { name: '林若悠' })).toHaveClass(
      'c-character-modal--route',
      'is-collapsed',
    );
  });

  it('closes with Escape through router.back', async () => {
    const user = userEvent.setup();
    window.history.pushState({}, '', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    renderShell();
    await waitForPreferenceHydration();

    await user.keyboard('{Escape}');

    expect(backMock).toHaveBeenCalledTimes(1);
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('falls back to the route version path when the modal has no prior history entry', async () => {
    const user = userEvent.setup();
    const restoreHistoryLength = mockHistoryLength(1);

    try {
      window.history.replaceState({}, '', '/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
      renderShell({ version: 'v49', initialVersion: 'v51' });
      await waitForPreferenceHydration('v51');

      await user.click(screen.getByRole('button', { name: '关闭详情' }));

      expect(backMock).not.toHaveBeenCalled();
      expect(replaceMock).toHaveBeenCalledWith('/v49');
    } finally {
      restoreHistoryLength();
    }
  });

  it('cycles previous and next route navigation through canonical clean character paths', async () => {
    const user = userEvent.setup();
    window.history.replaceState(
      {},
      '',
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?foo=bar&name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&shareExpired=1&share=frag123xyz&fragment=old&message=hello&rev=2',
    );
    const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
    expect(pushMock).toHaveBeenLastCalledWith(`${currentQiaoPath()}?foo=bar`);
    expect(pushMock.mock.calls.at(-1)?.[0]).not.toContain('share');
    expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
    expect(readModalNavigationSessionPath()).toBe(`${currentQiaoPath()}?foo=bar`);

    pushMock.mockClear();
    firstRender.unmount();
    window.history.replaceState({}, '', `${currentQiaoPath()}?foo=bar`);
    renderShell({ character: qiao, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    await user.click(screen.getAllByRole('button', { name: '上一个角色' })[0]);
    expect(pushMock).toHaveBeenLastCalledWith(`${currentLinPath()}?foo=bar`);
    expect(pushMock.mock.calls.at(-1)?.[0]).not.toContain('share');
    expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('2');
    expect(readModalNavigationSessionPath()).toBe(`${currentLinPath()}?foo=bar`);
  });

  it('cleans only share query parameters from modal route paths', () => {
    expect(cleanModalRoutePath('/v51/characters/林?foo=bar&share=x')).toBe('/v51/characters/林?foo=bar');
    expect(cleanModalRoutePath('/v51/characters/林?foo=bar&name=林&version=v49&shareExpired=1&fragment=a&message=b&rev=2&baz=qux')).toBe(
      '/v51/characters/林?foo=bar&baz=qux',
    );
  });

  it('disables previous and next route navigation when only one character is available', async () => {
    renderShell({ navigationCharacters: [lin] });
    await waitForPreferenceHydration();

    for (const button of screen.getAllByRole('button', { name: '上一个角色' })) {
      expect(button).toBeDisabled();
    }
    for (const button of screen.getAllByRole('button', { name: '下一个角色' })) {
      expect(button).toBeDisabled();
    }
  });

  it('disables previous and next route navigation when the current character is missing from the navigation list', async () => {
    renderShell({ character: lin, navigationCharacters: [qiao, { ...qiao, id: 3, name: '苏媚', aliases: [] }] });
    await waitForPreferenceHydration();

    for (const button of screen.getAllByRole('button', { name: '上一个角色' })) {
      expect(button).toBeDisabled();
    }
    for (const button of screen.getAllByRole('button', { name: '下一个角色' })) {
      expect(button).toBeDisabled();
    }
  });

  it('focuses the close button after render', async () => {
    renderShell();
    await waitForPreferenceHydration();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '关闭详情' })).toHaveFocus();
    });
  });

  it('returns focus to the first dialog control when Tab starts outside the modal', async () => {
    const outside = document.createElement('button');
    outside.type = 'button';
    outside.textContent = 'Outside';
    document.body.appendChild(outside);

    try {
      renderShell();
      await waitForPreferenceHydration();

      outside.focus();
      fireEvent.keyDown(document, { key: 'Tab' });

      expect(screen.getByRole('button', { name: '分享' })).toHaveFocus();
    } finally {
      outside.remove();
    }
  });

  it('keeps desktop previous and next controls reachable inside the modal focus trap', async () => {
    const user = userEvent.setup();
    renderShell();
    await waitForPreferenceHydration();

    const dialog = screen.getByRole('dialog', { name: '林若悠' });
    const dialogFocusable = getFocusableElements(dialog);
    const lastDialogControl = dialogFocusable.at(-1);
    const focusScopeElements = getModalFocusScopeElements();
    const desktopPrevious = document.querySelector<HTMLElement>('.c-modal-wrapper__desktop-nav-btn--prev');
    const desktopNext = document.querySelector<HTMLElement>('.c-modal-wrapper__desktop-nav-btn--next');
    const mobilePrevious = document.querySelector<HTMLElement>('.c-modal-wrapper__mobile-nav-overlay-btn--prev');
    const mobileNext = document.querySelector<HTMLElement>('.c-modal-wrapper__mobile-nav-overlay-btn--next');

    if (!lastDialogControl || !desktopPrevious || !desktopNext || !mobilePrevious || !mobileNext) {
      throw new Error('Expected focusable dialog and navigation controls');
    }

    expect(focusScopeElements).toContain(desktopPrevious);
    expect(focusScopeElements).toContain(desktopNext);
    expect(focusScopeElements).not.toContain(mobilePrevious);
    expect(focusScopeElements).not.toContain(mobileNext);
    expect(mobilePrevious).toHaveAttribute('aria-hidden', 'true');
    expect(mobilePrevious).toHaveAttribute('tabindex', '-1');

    lastDialogControl.focus();
    await user.tab();

    expect(desktopPrevious).toHaveFocus();
  });

  it('keeps hidden desktop navigation controls out of the mobile modal focus trap', async () => {
    setViewportWidth(390);
    renderShell();
    await waitForPreferenceHydration();

    const focusScopeElements = getModalFocusScopeElements();
    const desktopPrevious = document.querySelector<HTMLElement>('.c-modal-wrapper__desktop-nav-btn--prev');
    const desktopNext = document.querySelector<HTMLElement>('.c-modal-wrapper__desktop-nav-btn--next');
    const mobilePrevious = document.querySelector<HTMLElement>('.c-modal-wrapper__mobile-nav-overlay-btn--prev');
    const mobileNext = document.querySelector<HTMLElement>('.c-modal-wrapper__mobile-nav-overlay-btn--next');

    if (!desktopPrevious || !desktopNext || !mobilePrevious || !mobileNext) {
      throw new Error('Expected desktop and mobile navigation controls');
    }

    expect(focusScopeElements).toContain(mobilePrevious);
    expect(focusScopeElements).toContain(mobileNext);
    expect(focusScopeElements).not.toContain(desktopPrevious);
    expect(focusScopeElements).not.toContain(desktopNext);
    expect(desktopPrevious).toHaveAttribute('aria-hidden', 'true');
    expect(desktopPrevious).toHaveAttribute('tabindex', '-1');
  });

  it('returns focus to the last dialog control when Shift+Tab starts outside the modal', async () => {
    const outside = document.createElement('button');
    outside.type = 'button';
    outside.textContent = 'Outside';
    document.body.appendChild(outside);

    try {
      renderShell();
      await waitForPreferenceHydration();

      const focusable = getModalFocusScopeElements();
      const last = focusable.at(-1);
      if (!last) throw new Error('Expected route modal focus scope controls');

      outside.focus();
      fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });

      expect(last).toHaveFocus();
    } finally {
      outside.remove();
    }
  });

  it('locks body scroll while mounted and restores it on unmount', async () => {
    document.body.style.overflow = 'auto';
    document.body.style.position = 'relative';
    document.body.style.top = '1rem';
    document.body.style.width = '80%';

    const { unmount } = renderShell();
    await waitForPreferenceHydration();

    await waitFor(() => {
      expect(document.body.style.overflow).toBe('hidden');
      expect(document.body.style.position).toBe('fixed');
      expect(document.body.style.width).toBe('100%');
    });

    unmount();

    expect(document.body.style.overflow).toBe('auto');
    expect(document.body.style.position).toBe('relative');
    expect(document.body.style.top).toBe('1rem');
    expect(document.body.style.width).toBe('80%');
  });

  it('keeps the close and scroll effect stable when provider preferences hydrate from localStorage', async () => {
    window.localStorage.setItem(VERSION_STORAGE_KEY, JSON.stringify('v49'));
    const opener = document.createElement('button');
    opener.type = 'button';
    opener.textContent = 'Open modal';
    document.body.appendChild(opener);
    opener.focus();
    const openerFocusSpy = jest.spyOn(opener, 'focus');

    try {
      renderShell({ version: 'v51', initialVersion: 'v51' });

      await waitFor(() => {
        expect(screen.getByRole('button', { name: '关闭详情' })).toHaveFocus();
      });
      await waitForPreferenceHydration('v49');

      expect(openerFocusSpy).not.toHaveBeenCalled();
      expect(document.body.style.overflow).toBe('hidden');
      expect(document.body.style.position).toBe('fixed');
      expect(document.body.style.width).toBe('100%');
    } finally {
      openerFocusSpy.mockRestore();
      opener.remove();
    }
  });

  it('routes version changes without preserving share query', async () => {
    const user = userEvent.setup();
    window.history.replaceState(
      {},
      '',
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?foo=bar&share=frag123xyz&fragment=old',
    );
    renderShell();
    await waitForPreferenceHydration();

    await user.click(screen.getByRole('combobox', { name: '详情版本' }));
    await user.click(await screen.findByRole('option', { name: '4.9' }));

    expect(pushMock).toHaveBeenCalledWith('/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?foo=bar');
    expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
    expect(readModalNavigationSessionPath()).toBe('/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?foo=bar');
    const pushedPath = pushMock.mock.calls.at(-1)?.[0];
    expect(pushedPath).not.toContain('share');
    expect(pushedPath).not.toContain('fragment');
    await waitFor(() => {
      expect(screen.queryByRole('option', { name: '4.9' })).not.toBeInTheDocument();
    });
  });

  it('preserves live modal navigation depth across a remount for the pending path', async () => {
    const user = userEvent.setup();
    const goSpy = jest.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(4);
    window.history.replaceState({}, '', currentLinPath());

    try {
      const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();

      await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
      expect(pushMock).toHaveBeenLastCalledWith(currentQiaoPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(readModalNavigationSessionPath()).toBe(currentQiaoPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentQiaoPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toEqual(expect.any(String));

      firstRender.unmount();
      window.history.replaceState({}, '', currentQiaoPath());
      renderShell({ character: qiao, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: '返回上一角色' })).toBeInTheDocument();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getByRole('button', { name: '关闭详情' }));

      expect(goSpy).toHaveBeenCalledWith(-2);
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toBeNull();
      expect(backMock).not.toHaveBeenCalled();
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('preserves accepted pending depth when StrictMode reruns the route modal effect', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', currentLinPath());
    const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
    expect(pushMock).toHaveBeenLastCalledWith(currentQiaoPath());
    expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
    expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentQiaoPath());

    firstRender.unmount();
    window.history.replaceState({}, '', currentQiaoPath());
    render(
      <StrictMode>
        <UserPreferencesProvider initialVersion="v51">
          <CharacterModalShell
            character={qiao}
            version="v51"
            navigationCharacters={[lin, qiao]}
            shareLanding={undefined}
          />
        </UserPreferencesProvider>
      </StrictMode>,
    );
    await waitForPreferenceHydration();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '返回上一角色' })).toBeInTheDocument();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toBeNull();
    });

    await user.click(screen.getByRole('button', { name: '返回上一角色' }));

    expect(backMock).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('0');
    expect(readModalNavigationSessionPath()).toBe(currentLinPath());
    expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentLinPath());
    expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toEqual(expect.any(String));
  });

  it('clears stale pending modal navigation state even when the current path matches', async () => {
    window.history.replaceState({}, '', currentQiaoPath());
    setModalNavigationSession(1, currentQiaoPath());
    setModalNavigationPending(currentQiaoPath(), 60_000);

    renderShell({ character: qiao, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: '返回上一角色' })).not.toBeInTheDocument();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toBeNull();
    });
  });

  it('ignores close while a nested route push is pending from the first modal route', async () => {
    const user = userEvent.setup();
    const goSpy = jest.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(4);
    window.history.replaceState({}, '', currentLinPath());

    try {
      renderShell({ character: lin, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();

      await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
      expect(pushMock).toHaveBeenLastCalledWith(currentQiaoPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentQiaoPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toEqual(expect.any(String));

      await user.click(screen.getByRole('button', { name: '关闭详情' }));

      expect(goSpy).not.toHaveBeenCalled();
      expect(backMock).not.toHaveBeenCalled();
      expect(replaceMock).not.toHaveBeenCalled();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(readModalNavigationSessionPath()).toBe(currentQiaoPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentQiaoPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toEqual(expect.any(String));
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('ignores close while a deeper route push is pending from a committed nested route', async () => {
    const user = userEvent.setup();
    const goSpy = jest.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(5);
    window.history.replaceState({}, '', currentLinPath());

    try {
      const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();

      await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
      firstRender.unmount();
      window.history.replaceState({}, '', currentQiaoPath());
      renderShell({ character: qiao, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();
      await waitFor(() => {
        expect(screen.getByRole('button', { name: '返回上一角色' })).toBeInTheDocument();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
      expect(pushMock).toHaveBeenLastCalledWith(currentSuPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('2');
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentSuPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toEqual(expect.any(String));

      await user.click(screen.getByRole('button', { name: '关闭详情' }));

      expect(goSpy).not.toHaveBeenCalled();
      expect(backMock).not.toHaveBeenCalled();
      expect(replaceMock).not.toHaveBeenCalled();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('2');
      expect(readModalNavigationSessionPath()).toBe(currentSuPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentSuPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toEqual(expect.any(String));
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('keeps depth live after returning to a previous modal route that remounts', async () => {
    const user = userEvent.setup();
    const goSpy = jest.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(5);
    window.history.replaceState({}, '', currentLinPath());

    try {
      const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();

      await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
      expect(pushMock).toHaveBeenLastCalledWith(currentQiaoPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentQiaoPath());

      firstRender.unmount();
      window.history.replaceState({}, '', currentQiaoPath());
      const secondRender = renderShell({ character: qiao, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: '返回上一角色' })).toBeInTheDocument();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
      expect(pushMock).toHaveBeenLastCalledWith(currentSuPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('2');
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentSuPath());

      secondRender.unmount();
      window.history.replaceState({}, '', currentSuPath());
      const thirdRender = renderShell({ character: su, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: '返回上一角色' })).toBeInTheDocument();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('2');
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getByRole('button', { name: '返回上一角色' }));
      expect(backMock).toHaveBeenCalledTimes(1);
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(readModalNavigationSessionPath()).toBe(currentQiaoPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentQiaoPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toEqual(expect.any(String));

      thirdRender.unmount();
      window.history.replaceState({}, '', currentQiaoPath());
      renderShell({ character: qiao, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: '返回上一角色' })).toBeInTheDocument();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getByRole('button', { name: '关闭详情' }));

      expect(goSpy).toHaveBeenCalledWith(-2);
      expect(backMock).toHaveBeenCalledTimes(1);
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toBeNull();
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('ignores close while a previous route remount is pending', async () => {
    const user = userEvent.setup();
    const goSpy = jest.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(5);
    window.history.replaceState({}, '', currentLinPath());

    try {
      const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();

      await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
      firstRender.unmount();
      window.history.replaceState({}, '', currentQiaoPath());
      const secondRender = renderShell({ character: qiao, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();
      await waitFor(() => {
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
      secondRender.unmount();
      window.history.replaceState({}, '', currentSuPath());
      renderShell({ character: su, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();
      await waitFor(() => {
        expect(screen.getByRole('button', { name: '返回上一角色' })).toBeInTheDocument();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('2');
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getByRole('button', { name: '返回上一角色' }));
      expect(backMock).toHaveBeenCalledTimes(1);
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentQiaoPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toEqual(expect.any(String));

      await user.click(screen.getByRole('button', { name: '关闭详情' }));

      expect(goSpy).not.toHaveBeenCalled();
      expect(backMock).toHaveBeenCalledTimes(1);
      expect(replaceMock).not.toHaveBeenCalled();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(readModalNavigationSessionPath()).toBe(currentQiaoPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentQiaoPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toEqual(expect.any(String));
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('ignores duplicate modal route pushes while a pending path is waiting to remount', async () => {
    window.history.replaceState({}, '', currentLinPath());
    renderShell({ character: lin, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    const nextButton = screen.getAllByRole('button', { name: '下一个角色' })[0];
    fireEvent.click(nextButton);
    fireEvent.click(nextButton);

    expect(pushMock).toHaveBeenCalledTimes(1);
    expect(pushMock).toHaveBeenCalledWith(currentQiaoPath());
    expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
    expect(readModalNavigationSessionPath()).toBe(currentQiaoPath());
    expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentQiaoPath());
    expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toEqual(expect.any(String));
  });

  it('retries modal route pushes after a stale pending path blocks navigation', async () => {
    window.history.replaceState({}, '', currentLinPath());
    renderShell({ character: lin, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();
    setModalNavigationSession(1, currentQiaoPath());
    setModalNavigationPending(currentQiaoPath(), 60_000);

    fireEvent.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);

    expect(pushMock).toHaveBeenCalledTimes(1);
    expect(pushMock).toHaveBeenCalledWith(currentQiaoPath());
    expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
    expect(readModalNavigationSessionPath()).toBe(currentQiaoPath());
    expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentQiaoPath());
    expect(Number(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY))).toBeGreaterThan(Date.now() - 10_000);
  });

  it('reconciles stale forward pending from a committed nested route before retrying and closing', async () => {
    const user = userEvent.setup();
    const goSpy = jest.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(5);
    window.history.replaceState({}, '', currentLinPath());

    try {
      const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();

      await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
      firstRender.unmount();
      window.history.replaceState({}, '', currentQiaoPath());
      const secondRender = renderShell({ character: qiao, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();
      await waitFor(() => {
        expect(screen.getByRole('button', { name: '返回上一角色' })).toBeInTheDocument();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('2');
      expect(readModalNavigationSessionPath()).toBe(currentSuPath());
      expect(readModalNavigationPathStack()).toEqual([currentLinPath(), currentQiaoPath(), currentSuPath()]);
      setModalNavigationPending(currentSuPath(), 60_000);

      await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
      expect(pushMock).toHaveBeenLastCalledWith(currentSuPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('2');
      expect(readModalNavigationSessionPath()).toBe(currentSuPath());
      expect(readModalNavigationPathStack()).toEqual([currentLinPath(), currentQiaoPath(), currentSuPath()]);
      expect(Number(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY))).toBeGreaterThan(Date.now() - 10_000);

      secondRender.unmount();
      window.history.replaceState({}, '', currentSuPath());
      renderShell({ character: su, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();
      await waitFor(() => {
        expect(screen.getByRole('button', { name: '返回上一角色' })).toBeInTheDocument();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('2');
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getByRole('button', { name: '关闭详情' }));

      expect(goSpy).toHaveBeenCalledWith(-3);
      expect(backMock).not.toHaveBeenCalled();
      expect(replaceMock).not.toHaveBeenCalled();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toBeNull();
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('reconciles stale forward pending before closing the committed nested route', async () => {
    const user = userEvent.setup();
    const goSpy = jest.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(5);
    window.history.replaceState({}, '', currentQiaoPath());
    setModalNavigationStackSession(2, currentSuPath(), [currentLinPath(), currentQiaoPath(), currentSuPath()]);
    setModalNavigationPending(currentSuPath(), 60_000);

    try {
      renderShell({ character: qiao, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();

      await user.click(screen.getByRole('button', { name: '关闭详情' }));

      expect(goSpy).toHaveBeenCalledWith(-2);
      expect(backMock).not.toHaveBeenCalled();
      expect(replaceMock).not.toHaveBeenCalled();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toBeNull();
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('keeps the old modal locked while a depth-one previous route remount is pending', async () => {
    const user = userEvent.setup();
    const goSpy = jest.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(4);
    window.history.replaceState({}, '', currentLinPath());

    try {
      const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();

      await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
      firstRender.unmount();
      window.history.replaceState({}, '', currentQiaoPath());
      const secondRender = renderShell({ character: qiao, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();
      await waitFor(() => {
        expect(screen.getByRole('button', { name: '返回上一角色' })).toBeInTheDocument();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      const returnButton = screen.getByRole('button', { name: '返回上一角色' });
      await user.click(returnButton);
      expect(backMock).toHaveBeenCalledTimes(1);
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('0');
      expect(readModalNavigationSessionPath()).toBe(currentLinPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentLinPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toEqual(expect.any(String));

      await user.click(returnButton);
      await user.click(screen.getByRole('button', { name: '关闭详情' }));

      expect(backMock).toHaveBeenCalledTimes(1);
      expect(goSpy).not.toHaveBeenCalled();
      expect(replaceMock).not.toHaveBeenCalled();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('0');
      expect(readModalNavigationSessionPath()).toBe(currentLinPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentLinPath());

      secondRender.unmount();
      window.history.replaceState({}, '', currentLinPath());
      renderShell({ character: lin, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();

      await waitFor(() => {
        expect(screen.queryByRole('button', { name: '返回上一角色' })).not.toBeInTheDocument();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY)).toBeNull();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toBeNull();
      });
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('reconciles stale pending previous navigation before retrying the previous route', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', currentLinPath());

    const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
    firstRender.unmount();
    window.history.replaceState({}, '', currentQiaoPath());
    renderShell({ character: qiao, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '返回上一角色' })).toBeInTheDocument();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
    });

    setModalNavigationPending(currentLinPath(), 60_000);
    window.sessionStorage.setItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY, '0');

    await user.click(screen.getByRole('button', { name: '返回上一角色' }));

    expect(backMock).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('0');
    expect(readModalNavigationSessionPath()).toBe(currentLinPath());
    expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentLinPath());
    expect(Number(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY))).toBeGreaterThan(Date.now() - 10_000);
  });

  it('reconciles stale pending previous navigation before closing the committed nested route', async () => {
    const user = userEvent.setup();
    const goSpy = jest.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(5);
    window.history.replaceState({}, '', currentLinPath());

    try {
      const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();

      await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
      firstRender.unmount();
      window.history.replaceState({}, '', currentQiaoPath());
      const secondRender = renderShell({ character: qiao, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();
      await waitFor(() => {
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
      secondRender.unmount();
      window.history.replaceState({}, '', currentSuPath());
      renderShell({ character: su, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();
      await waitFor(() => {
        expect(screen.getByRole('button', { name: '返回上一角色' })).toBeInTheDocument();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('2');
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getByRole('button', { name: '返回上一角色' }));
      expect(backMock).toHaveBeenCalledTimes(1);
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(readModalNavigationSessionPath()).toBe(currentQiaoPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentQiaoPath());

      window.history.replaceState({}, '', currentQiaoPath());
      setModalNavigationPending(currentQiaoPath(), 60_000);
      await user.click(screen.getByRole('button', { name: '关闭详情' }));

      expect(goSpy).toHaveBeenCalledWith(-2);
      expect(backMock).toHaveBeenCalledTimes(1);
      expect(replaceMock).not.toHaveBeenCalled();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toBeNull();
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('recovers from a stale pending route before closing the committed first modal layer', async () => {
    const user = userEvent.setup();
    const goSpy = jest.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(4);
    window.history.replaceState({}, '', currentLinPath());

    try {
      renderShell({ character: lin, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();
      setModalNavigationSession(1, currentQiaoPath());
      setModalNavigationPending(currentQiaoPath(), 60_000);

      await user.click(screen.getByRole('button', { name: '关闭详情' }));

      expect(backMock).toHaveBeenCalledTimes(1);
      expect(goSpy).not.toHaveBeenCalled();
      expect(replaceMock).not.toHaveBeenCalled();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toBeNull();
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('keeps close as a no-op while a fresh pending route is waiting to remount', async () => {
    const user = userEvent.setup();
    const goSpy = jest.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(4);
    window.history.replaceState({}, '', currentLinPath());

    try {
      renderShell({ character: lin, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();
      setModalNavigationSession(1, currentQiaoPath());
      setModalNavigationPending(currentQiaoPath());

      await user.click(screen.getByRole('button', { name: '关闭详情' }));

      expect(backMock).not.toHaveBeenCalled();
      expect(goSpy).not.toHaveBeenCalled();
      expect(replaceMock).not.toHaveBeenCalled();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(readModalNavigationSessionPath()).toBe(currentQiaoPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentQiaoPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toEqual(expect.any(String));
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('routes character links to canonical modal paths', async () => {
    const user = userEvent.setup();
    window.history.replaceState(
      {},
      '',
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?foo=bar&share=frag123xyz',
    );
    renderShell({
      character: {
        ...lin,
        rawText: '相关人物：阵天宗宗主',
      },
    });
    await waitForPreferenceHydration();

    await user.click(screen.getByRole('button', { name: '阵天宗宗主' }));

    expect(pushMock).toHaveBeenCalledWith(`${currentQiaoPath()}?foo=bar`);
    expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
    expect(readModalNavigationSessionPath()).toBe(`${currentQiaoPath()}?foo=bar`);
  });

  it('ignores stale stored modal navigation depth from another modal path', async () => {
    const user = userEvent.setup();
    const goSpy = jest.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(4);
    window.history.replaceState({}, '', currentLinPath());
    setModalNavigationSession(2, currentQiaoPath());

    try {
      renderShell();
      await waitForPreferenceHydration();

      await waitFor(() => {
        expect(screen.queryByRole('button', { name: '返回上一角色' })).not.toBeInTheDocument();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getByRole('button', { name: '关闭详情' }));

      expect(goSpy).not.toHaveBeenCalled();
      expect(backMock).toHaveBeenCalledTimes(1);
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('ignores stale stored modal navigation depth from the same modal path', async () => {
    const user = userEvent.setup();
    const goSpy = jest.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(4);
    window.history.replaceState({}, '', currentLinPath());
    setModalNavigationSession(2, currentLinPath());

    try {
      renderShell();
      await waitForPreferenceHydration();

      await waitFor(() => {
        expect(screen.queryByRole('button', { name: '返回上一角色' })).not.toBeInTheDocument();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY)).toBeNull();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getByRole('button', { name: '关闭详情' }));

      expect(goSpy).not.toHaveBeenCalled();
      expect(backMock).toHaveBeenCalledTimes(1);
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('ignores stored modal navigation depth when the pending path does not match the current path', async () => {
    const user = userEvent.setup();
    const goSpy = jest.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(4);
    window.history.replaceState({}, '', currentQiaoPath());
    setModalNavigationSession(2, currentQiaoPath());
    window.sessionStorage.setItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY, currentLinPath());

    try {
      renderShell({ character: qiao, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();

      await waitFor(() => {
        expect(screen.queryByRole('button', { name: '返回上一角色' })).not.toBeInTheDocument();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY)).toBeNull();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getByRole('button', { name: '关闭详情' }));

      expect(goSpy).not.toHaveBeenCalled();
      expect(backMock).toHaveBeenCalledTimes(1);
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('closes a live nested route modal stack back to the gallery and clears navigation depth', async () => {
    const user = userEvent.setup();
    const goSpy = jest.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(5);
    window.history.replaceState({}, '', currentLinPath());

    try {
      const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();

      await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
      firstRender.unmount();
      window.history.replaceState({}, '', currentQiaoPath());
      const secondRender = renderShell({ character: qiao, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();
      await waitFor(() => {
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
      secondRender.unmount();
      window.history.replaceState({}, '', currentSuPath());
      renderShell({ character: su, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: '返回上一角色' })).toBeInTheDocument();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('2');

      await user.click(screen.getByRole('button', { name: '关闭详情' }));

      expect(goSpy).toHaveBeenCalledWith(-3);
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY)).toBeNull();
      expect(backMock).not.toHaveBeenCalled();
      expect(replaceMock).not.toHaveBeenCalled();
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('returns to the previous route modal layer without closing when live navigation depth is positive', async () => {
    const user = userEvent.setup();
    const goSpy = jest.spyOn(window.history, 'go').mockImplementation(() => {});
    window.history.replaceState({}, '', currentLinPath());

    try {
      const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();

      await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
      firstRender.unmount();
      window.history.replaceState({}, '', currentQiaoPath());
      const secondRender = renderShell({ character: qiao, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();
      await waitFor(() => {
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
      secondRender.unmount();
      window.history.replaceState({}, '', currentSuPath());
      renderShell({ character: su, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();
      await waitFor(() => {
        expect(screen.getByRole('button', { name: '返回上一角色' })).toBeInTheDocument();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('2');
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getByRole('button', { name: '返回上一角色' }));

      expect(backMock).toHaveBeenCalledTimes(1);
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(readModalNavigationSessionPath()).toBe(currentQiaoPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentQiaoPath());
      expect(goSpy).not.toHaveBeenCalled();
      expect(replaceMock).not.toHaveBeenCalled();
    } finally {
      goSpy.mockRestore();
    }
  });

  it('ignores duplicate previous-route navigation while a previous remount is pending', async () => {
    const user = userEvent.setup();
    const goSpy = jest.spyOn(window.history, 'go').mockImplementation(() => {});
    window.history.replaceState({}, '', currentLinPath());

    try {
      const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();

      await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
      firstRender.unmount();
      window.history.replaceState({}, '', currentQiaoPath());
      const secondRender = renderShell({ character: qiao, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();
      await waitFor(() => {
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
      secondRender.unmount();
      window.history.replaceState({}, '', currentSuPath());
      renderShell({ character: su, navigationCharacters: [lin, qiao, su] });
      await waitForPreferenceHydration();
      await waitFor(() => {
        expect(screen.getByRole('button', { name: '返回上一角色' })).toBeInTheDocument();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('2');
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      const backButton = screen.getByRole('button', { name: '返回上一角色' });
      await user.click(backButton);
      expect(backMock).toHaveBeenCalledTimes(1);
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(readModalNavigationSessionPath()).toBe(currentQiaoPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentQiaoPath());

      await user.click(backButton);

      expect(backMock).toHaveBeenCalledTimes(1);
      expect(goSpy).not.toHaveBeenCalled();
      expect(replaceMock).not.toHaveBeenCalled();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(readModalNavigationSessionPath()).toBe(currentQiaoPath());
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentQiaoPath());
    } finally {
      goSpy.mockRestore();
    }
  });

  it('does not reduce live modal navigation depth after router.back emits popstate', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', currentLinPath());

    const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao, su] });
    await waitForPreferenceHydration();

    await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
    firstRender.unmount();
    window.history.replaceState({}, '', currentQiaoPath());
    const secondRender = renderShell({ character: qiao, navigationCharacters: [lin, qiao, su] });
    await waitForPreferenceHydration();
    await waitFor(() => {
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
    });

    await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
    secondRender.unmount();
    window.history.replaceState({}, '', currentSuPath());
    renderShell({ character: su, navigationCharacters: [lin, qiao, su] });
    await waitForPreferenceHydration();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '返回上一角色' })).toBeInTheDocument();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('2');
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
    });

    await user.click(screen.getByRole('button', { name: '返回上一角色' }));
    fireEvent.popState(window);

    expect(window.sessionStorage.getItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
    expect(screen.getByRole('button', { name: '返回上一角色' })).toBeInTheDocument();
  });
});
