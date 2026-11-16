import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LoreModalShell } from "./LoreModalShell";
import { UserPreferencesProvider } from '@/features/preferences/UserPreferencesProvider';
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';
import { SearchHighlightProvider } from '@/shared/search/SearchHighlight';
import type { LoreRecord } from '@daoyuan/content/lore/domain';
import { encodeFavoriteListPreference, encodeVersionPreference } from '@/features/preferences/preference-storage-codecs';
import { FAVORITES_STORAGE_KEY, VERSION_STORAGE_KEY } from '@/features/preferences/preferences';
import type { ModalSurfaceName } from '../modal-surface';

const backMock = vi.hoisted(() => vi.fn());
const replaceMock = vi.hoisted(() => vi.fn());
const pushMock = vi.hoisted(() => vi.fn());
const prefetchMock = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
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
    matches: query === '(max-width: 47.99rem)',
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
            source={{ kind: 'builtin', version: 'v51', entry: targetEntry }}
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

describe('LoreModalShell search presentation', () => {
  beforeEach(() => {
    backMock.mockClear();
    replaceMock.mockClear();
    pushMock.mockClear();
    prefetchMock.mockClear();
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState({}, '', '/v51/lore/%E5%9C%B0%E7%82%B9/89-%E4%B8%9C%E6%9E%81%E9%9D%92%E6%9C%A8%E5%9F%9F');
  });

  it('highlights matching title, keyword, and markdown text from the search state', async () => {
    const { container } = renderLoreShell('青木');
    await waitForPreferenceHydration();

    expect(Array.from(container.querySelectorAll('mark')).map((node) => node.textContent))
      .toEqual(['青木', '青木', '青木']);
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
    expect(screen.queryByRole('button', { name: 'Read entry' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: entry.title })).toHaveClass('c-lore--text');
  });

  it('opens an entry with artwork on its cover, under one control bar', async () => {
    renderLoreShell('', { ...entry, images: [managedImage(0)] });
    await waitForPreferenceHydration();

    const dialog = screen.getByRole('dialog', { name: entry.title });
    expect(dialog).toHaveClass('c-lore');
    expect(dialog).not.toHaveClass('c-lore--text');
    const bar = dialog.querySelector('.c-lore__bar')!;
    expect(bar.lastElementChild).toHaveAccessibleName('Close details');
    expect(bar.lastElementChild).toHaveAttribute('title', 'Close details');
    expect(dialog.querySelector('.c-lore__media')).not.toBeNull();
    expect([...dialog.querySelectorAll('.c-lore__badge')].map((badge) => badge.textContent)).toEqual(['5.1', '地点']);
    expect(screen.getByText(entry.rawText).closest('.c-lore__body')).toHaveAttribute('aria-hidden', 'true');
  });

  it.each(['desktop', 'mobile'] as const)(
    'keeps the embed destination and the read toggle operable on %s',
    async (viewport) => {
      if (viewport === 'mobile') useMobileViewport();
      renderLoreShell('', { ...entry, images: [managedImage(0)] }, 'embed');
      await waitForPreferenceHydration();

      expect(screen.getByRole('link', { name: 'Open in Daoyuan WIKI' })).toHaveAttribute(
        'href',
        '/v51/lore/%E5%9C%B0%E7%82%B9/89-%E4%B8%9C%E6%9E%81%E9%9D%92%E6%9C%A8%E5%9F%9F',
      );
      expect(screen.getByText(entry.rawText).closest('[aria-hidden="true"], [inert]'))
        .not.toBeNull();
      const read = screen.getByRole('button', { name: 'Read entry' });
      expect(read).toHaveAttribute('aria-expanded', 'false');
      fireEvent.click(read);
      expect(screen.getByText(entry.rawText).closest('[aria-hidden="true"], [inert]'))
        .toBeNull();
      // Reading collapses the artwork to a strip; the same toggle returns to the cover.
      expect(screen.getByRole('dialog', { name: entry.title })).toHaveClass('is-collapsed');
      const hide = screen.getByRole('button', { name: 'Hide entry' });
      expect(hide).toHaveAttribute('aria-expanded', 'true');
      fireEvent.click(hide);
      expect(screen.getByText(entry.rawText).closest('[aria-hidden="true"], [inert]'))
        .not.toBeNull();
      expect(screen.getByRole('dialog', { name: entry.title })).not.toHaveClass('is-collapsed');
    },
  );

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
