import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { VersionKey } from '../config/versions';
import type { CharacterRecord } from '../domain/character';
import { FAVORITES_STORAGE_KEY, VERSION_STORAGE_KEY } from '../domain/preferences';
import { CharacterModalShell } from './CharacterModalShell';
import { UserPreferencesProvider } from './UserPreferencesProvider';

const backMock = jest.fn();
const replaceMock = jest.fn();
const pushMock = jest.fn();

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

const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
    .filter((element) => element.tabIndex >= 0);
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
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?share=frag123xyz&fragment=old&message=hello&rev=2',
    );
    const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
    expect(pushMock).toHaveBeenLastCalledWith('/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89');
    expect(pushMock.mock.calls.at(-1)?.[0]).not.toContain('?');
    expect(window.sessionStorage.getItem('daoyuan_modal_navigation_depth')).toBe('1');

    pushMock.mockClear();
    firstRender.unmount();
    renderShell({ character: qiao, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    await user.click(screen.getAllByRole('button', { name: '上一个角色' })[0]);
    expect(pushMock).toHaveBeenLastCalledWith('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(pushMock.mock.calls.at(-1)?.[0]).not.toContain('?');
    expect(window.sessionStorage.getItem('daoyuan_modal_navigation_depth')).toBe('2');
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

  it('returns focus to the last dialog control when Shift+Tab starts outside the modal', async () => {
    const outside = document.createElement('button');
    outside.type = 'button';
    outside.textContent = 'Outside';
    document.body.appendChild(outside);

    try {
      renderShell();
      await waitForPreferenceHydration();

      const dialog = screen.getByRole('dialog', { name: '林若悠' });
      const focusable = getFocusableElements(dialog);
      const last = focusable.at(-1);
      if (!last) throw new Error('Expected route modal focusable controls');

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
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?share=frag123xyz&fragment=old',
    );
    renderShell();
    await waitForPreferenceHydration();

    await user.click(screen.getByRole('combobox', { name: '详情版本' }));
    await user.click(await screen.findByRole('option', { name: '4.9' }));

    expect(pushMock).toHaveBeenCalledWith('/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(window.sessionStorage.getItem('daoyuan_modal_navigation_depth')).toBe('1');
    const pushedPath = pushMock.mock.calls.at(-1)?.[0];
    expect(pushedPath).not.toContain('share');
    expect(pushedPath).not.toContain('fragment');
    await waitFor(() => {
      expect(screen.queryByRole('option', { name: '4.9' })).not.toBeInTheDocument();
    });
  });

  it('routes character links to canonical modal paths', async () => {
    const user = userEvent.setup();
    renderShell({
      character: {
        ...lin,
        rawText: '相关人物：阵天宗宗主',
      },
    });
    await waitForPreferenceHydration();

    await user.click(screen.getByRole('button', { name: '阵天宗宗主' }));

    expect(pushMock).toHaveBeenCalledWith('/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89');
    expect(window.sessionStorage.getItem('daoyuan_modal_navigation_depth')).toBe('1');
  });

  it('closes a nested route modal stack back to the gallery and clears navigation depth', async () => {
    const user = userEvent.setup();
    const goSpy = jest.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(4);
    window.sessionStorage.setItem('daoyuan_modal_navigation_depth', '2');

    try {
      renderShell();
      await waitForPreferenceHydration();

      await user.click(screen.getByRole('button', { name: '关闭详情' }));

      expect(goSpy).toHaveBeenCalledWith(-3);
      expect(window.sessionStorage.getItem('daoyuan_modal_navigation_depth')).toBeNull();
      expect(backMock).not.toHaveBeenCalled();
      expect(replaceMock).not.toHaveBeenCalled();
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('returns to the previous route modal layer without closing when navigation depth is positive', async () => {
    const user = userEvent.setup();
    const goSpy = jest.spyOn(window.history, 'go').mockImplementation(() => {});
    window.sessionStorage.setItem('daoyuan_modal_navigation_depth', '2');

    try {
      renderShell();
      await waitForPreferenceHydration();

      await user.click(screen.getByRole('button', { name: '返回上一角色' }));

      expect(backMock).toHaveBeenCalledTimes(1);
      expect(window.sessionStorage.getItem('daoyuan_modal_navigation_depth')).toBe('1');
      expect(goSpy).not.toHaveBeenCalled();
      expect(replaceMock).not.toHaveBeenCalled();
    } finally {
      goSpy.mockRestore();
    }
  });
});
