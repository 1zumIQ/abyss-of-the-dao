import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
import type { ModalSurfaceName } from '../ui/modal-surface';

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
  images: [],
};

async function waitForPreferenceHydration() {
  await waitFor(() => {
    expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(encodeFavoriteListPreference([]));
    expect(window.localStorage.getItem(VERSION_STORAGE_KEY)).toBe(encodeVersionPreference('v51'));
  });
}

const originalMatchMedia = window.matchMedia;

function useMobileViewport() {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query === '(max-width: 45rem)',
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

afterEach(() => {
  window.matchMedia = originalMatchMedia;
});

function renderLoreShell(
  query = '',
  targetEntry = entry,
  surface: ModalSurfaceName = 'default',
) {
  return render(
    <UserPreferencesProvider initialVersion="v51">
      <ModalInteractionProvider>
        <SearchHighlightProvider query={query}>
          <LoreModalShell
            version="v51"
            entry={targetEntry}
            loreEntries={[targetEntry]}
            characterLinks={[]}
            surface={surface}
          />
        </SearchHighlightProvider>
      </ModalInteractionProvider>
    </UserPreferencesProvider>,
  );
}

function managedImage(index: number): LoreRecord['images'][number] {
  return {
    url: `https://assets.example/characters/images/v1/lore-${index}.image.0123456789.webp`,
    width: 1_024,
    height: 1_536,
    blurDataURL: 'data:image/webp;base64,UklGRg==',
    og: {
      url: `https://assets.example/characters/images/v1/lore-${index}-og.image.0123456789.webp`,
      width: 1_200,
      height: 630,
    },
    theme: index === 0 ? 'default' : 'special',
    tags: [],
  };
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

    expect(Array.from(container.querySelectorAll('mark')).map((node) => node.textContent))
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

describe('LoreModalShell managed media', () => {
  beforeEach(() => {
    backMock.mockClear();
    replaceMock.mockClear();
    pushMock.mockClear();
    prefetchMock.mockClear();
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState({}, '', '/v51/lore/%E5%9C%B0%E7%82%B9/89-%E4%B8%9C%E6%9E%81%E9%9D%92%E6%9C%A8%E5%9F%9F');
  });

  it('keeps text-only entries free of an empty media surface', async () => {
    renderLoreShell();
    await waitForPreferenceHydration();

    expect(screen.queryByRole('button', { name: "Preview 东极青木域 at full size" }))
      .not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: "Switch image" })).not.toBeInTheDocument();
    expect(screen.getByText(entry.rawText).closest('[aria-hidden="true"], [inert]')).toBeNull();
    expect(screen.queryByRole('button', { name: "Read content" })).not.toBeInTheDocument();
  });

  it('aligns the embed wiki link with the frame controls while the reveal action stays in the header', async () => {
    renderLoreShell('', { ...entry, images: [managedImage(0)] }, 'embed');
    await waitForPreferenceHydration();

    expect(screen.getByRole('button', { name: "Preview 东极青木域 at full size" }))
      .toBeInTheDocument();
    expect(screen.queryByRole('group', { name: "Switch image" })).not.toBeInTheDocument();
    const header = screen.getByRole('heading', { name: entry.title }).closest('header');
    expect(header).not.toBeNull();
    const controls = document.querySelector('.c-modal-frame__controls');
    expect(controls).not.toBeNull();
    const wikiLink = within(controls as HTMLElement).getByRole('link', { name: "Open in Daoyuan WIKI" });
    expect(wikiLink).toHaveAttribute(
      'href',
      '/v51/lore/%E5%9C%B0%E7%82%B9/89-%E4%B8%9C%E6%9E%81%E9%9D%92%E6%9C%A8%E5%9F%9F',
    );
    expect(within(header!).queryByRole('link', { name: "Open in Daoyuan WIKI" }))
      .not.toBeInTheDocument();
    const revealButton = within(header!).getByRole('button', { name: "Expand entry content" });
    const body = document.querySelector('.c-modal-entry__body');
    expect(body).toHaveAttribute('aria-hidden', 'true');
    fireEvent.click(revealButton);
    expect(body).not.toHaveAttribute('aria-hidden');
    expect(within(header!).queryByRole('button', { name: "Expand entry content" })).not.toBeInTheDocument();
    expect(within(controls as HTMLElement).getByRole('link', { name: "Open in Daoyuan WIKI" })).toBe(wikiLink);
  });

  it('keeps the embed wiki link in the summary header on mobile viewports', async () => {
    useMobileViewport();
    renderLoreShell('', { ...entry, images: [managedImage(0)] }, 'embed');
    await waitForPreferenceHydration();

    const header = screen.getByRole('heading', { name: entry.title }).closest('header');
    expect(header).not.toBeNull();
    expect(within(header!).getByRole('link', { name: "Open in Daoyuan WIKI" })).toHaveAttribute(
      'href',
      '/v51/lore/%E5%9C%B0%E7%82%B9/89-%E4%B8%9C%E6%9E%81%E9%9D%92%E6%9C%A8%E5%9F%9F',
    );
    const controls = document.querySelector('.c-modal-frame__controls');
    expect(controls).not.toBeNull();
    expect(within(controls as HTMLElement).queryByRole('link', { name: "Open in Daoyuan WIKI" }))
      .not.toBeInTheDocument();
  });

  it('projects every theme into one index-only image group', async () => {
    renderLoreShell('', { ...entry, images: [managedImage(0), managedImage(1)] });
    await waitForPreferenceHydration();

    const secondImage = screen.getByRole('button', { name: "image 2" });
    expect(screen.getByRole('group', { name: "Switch image" })).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();

    fireEvent.click(secondImage);
    expect(secondImage).toHaveAttribute('aria-pressed', 'true');
  });
});
