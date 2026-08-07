import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LoreModalShell } from './LoreModalShell';
import { UserPreferencesProvider } from '@/modules/catalog/preferences/client';
import { ModalInteractionProvider } from '@/modules/catalog/modal/client';
import { SearchHighlightProvider } from '@/shared/ui';
import type { LoreRecord } from '@daoyuan/catalog/lore/domain';
import {
  encodeFavoriteListPreference,
  encodeVersionPreference,
  FAVORITES_STORAGE_KEY,
  VERSION_STORAGE_KEY,
} from '@/modules/catalog/preferences/domain';

const backMock = vi.hoisted(() => vi.fn());
const replaceMock = vi.hoisted(() => vi.fn());
const pushMock = vi.hoisted(() => vi.fn());
const prefetchMock = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation'); return createNextNavigationMock({
  useRouter: () => ({ back: backMock, replace: replaceMock, push: pushMock, prefetch: prefetchMock }),
  usePathname: vi.fn(() => window.location.pathname),
  useSearchParams: () => new URLSearchParams(window.location.search),
}); });

const entry: LoreRecord = {
  id: 89,
  category: '地点',
  title: '东极青木域',
  keys: ['青木域'],
  enabled: true,
  sourceComment: '',
  rawText: '青木灵气汇聚之地。',
};

async function waitForPreferenceHydration() {
  await waitFor(() => {
    expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(encodeFavoriteListPreference([]));
    expect(window.localStorage.getItem(VERSION_STORAGE_KEY)).toBe(encodeVersionPreference('v51'));
  });
}

function renderLoreShell(query = '') {
  return render(
    <UserPreferencesProvider initialVersion="v51">
      <ModalInteractionProvider>
        <SearchHighlightProvider query={query}>
          <LoreModalShell
            version="v51"
            entry={entry}
            loreEntries={[entry]}
            characterLinks={[]}
            surface="default"
          />
        </SearchHighlightProvider>
      </ModalInteractionProvider>
    </UserPreferencesProvider>,
  );
}

describe('LoreModalShell Escape hardening', () => {
  beforeEach(() => {
    backMock.mockClear();
    replaceMock.mockClear();
    pushMock.mockClear();
    prefetchMock.mockClear();
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState({}, '', '/v51/lore/%E5%9C%B0%E7%82%B9/89-%E4%B8%9C%E6%9E%81%E9%9D%92%E6%9C%A8%E5%9F%9F');
  });

  it('ignores Escape when defaultPrevented', async () => {
    renderLoreShell();
    await waitForPreferenceHydration();

    const preventEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
      }
    };
    document.addEventListener('keydown', preventEscape, true);
    try {
      document.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      }));
    } finally {
      document.removeEventListener('keydown', preventEscape, true);
    }

    expect(backMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: '东极青木域' })).toBeInTheDocument();
  });

  it('ignores Escape while a mount-owned term popover is open', async () => {
    renderLoreShell();
    await waitForPreferenceHydration();

    const openPopover = document.createElement('dao-term-popover');
    openPopover.setAttribute('data-dao-term-popover-open', 'true');
    document.body.append(openPopover);

    document.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    }));

    expect(backMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: '东极青木域' })).toBeInTheDocument();

    openPopover.remove();
  });

  it('highlights matching title, keyword, and markdown text from the search state', async () => {
    const { container } = renderLoreShell('青木');
    await waitForPreferenceHydration();

    expect(Array.from(container.querySelectorAll('.c-search-highlight')).map((node) => node.textContent))
      .toEqual(['青木', '青木', '青木']);
  });
});

describe('LoreModalShell backdrop dismissal', () => {
  beforeEach(() => {
    backMock.mockClear();
    replaceMock.mockClear();
    pushMock.mockClear();
    prefetchMock.mockClear();
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState({}, '', '/v51/lore/%E5%9C%B0%E7%82%B9/89-%E4%B8%9C%E6%9E%81%E9%9D%92%E6%9C%A8%E5%9F%9F');
  });

  function getBackdrop() {
    const backdrop = document.querySelector('.l-modal-backdrop');
    expect(backdrop).not.toBeNull();
    return backdrop as Element;
  }

  it('closes when the press starts and ends on the backdrop itself', async () => {
    renderLoreShell();
    await waitForPreferenceHydration();

    const backdrop = getBackdrop();
    fireEvent.pointerDown(backdrop);
    fireEvent.pointerUp(backdrop);
    expect(backMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
    fireEvent.click(backdrop);

    expect(backMock.mock.calls.length + replaceMock.mock.calls.length).toBeGreaterThan(0);
  });

  it('ignores a press that starts on the backdrop but ends inside the dialog', async () => {
    renderLoreShell();
    await waitForPreferenceHydration();

    fireEvent.pointerDown(getBackdrop());
    const dialog = screen.getByRole('dialog', { name: '东极青木域' });
    fireEvent.pointerUp(dialog);
    fireEvent.click(dialog);

    expect(backMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('ignores a press that starts inside the dialog and ends on the backdrop', async () => {
    renderLoreShell();
    await waitForPreferenceHydration();

    fireEvent.pointerDown(screen.getByRole('dialog', { name: '东极青木域' }));
    const backdrop = getBackdrop();
    fireEvent.pointerUp(backdrop);
    fireEvent.click(backdrop);

    expect(backMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });
});
