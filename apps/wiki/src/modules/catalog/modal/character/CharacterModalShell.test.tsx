import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, type ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import type { VersionKey } from '@daoyuan/catalog/versioning';
import type { CharacterRecord } from '@daoyuan/catalog/character/domain';
import {
  FAVORITES_STORAGE_KEY,
  PORTRAIT_STORAGE_KEY,
  VERSION_STORAGE_KEY,
  encodeFavoriteListPreference,
  encodeVersionPreference,
} from '@/modules/catalog/preferences/domain';
import type { ShareLandingPayload } from '@/modules/catalog/sharing/domain';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { CharacterModalShell, MissingCharacterModalShell, cleanModalRoutePath } from './CharacterModalShell';
import { ModalInteractionProvider, useModalInteraction } from '@/modules/catalog/modal/client';
import { UserPreferencesProvider } from '@/modules/catalog/preferences/client';
import {
  consumeShareModalPendingTarget,
  ShareLandingInteractionInitializer,
} from '@/modules/catalog/sharing/modal-opening';
import { resetPrefetchedRoutes } from '@/modules/catalog/modal/client';
import {
  createEmbedCloseMessage,
  encodeDaoyuanEmbedMessage,
} from '@daoyuan/catalog/embed/protocol/messages';
import { EMBED_MODAL_ROUTE_ADAPTER } from '../ui/modal-surface';
import type { LoreTermLinkSource } from '@daoyuan/catalog/terms/domain';
import { resolveChangelogModalRoute } from '@/modules/catalog/changelog/modal-opening';
import { resolveGalleryModalRoute } from '@/modules/catalog/gallery/modal-opening';

const backMock = vi.hoisted(() => vi.fn());
const replaceMock = vi.hoisted(() => vi.fn());
const pushMock = vi.hoisted(() => vi.fn());
const prefetchMock = vi.hoisted(() => vi.fn());
const MODAL_NAVIGATION_DEPTH_STORAGE_KEY = 'daoyuan_modal_navigation_depth';
const MODAL_NAVIGATION_SESSION_STORAGE_KEY = 'daoyuan_modal_navigation_session';
const MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY = 'daoyuan_modal_navigation_pending_path';
const MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY = 'daoyuan_modal_navigation_pending_at';
const MODAL_NAVIGATION_OPTIONS = { scroll: false };
const originalParentDescriptor = Object.getOwnPropertyDescriptor(window, 'parent');

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation'); return createNextNavigationMock({
  useRouter: () => ({ back: backMock, replace: replaceMock, push: pushMock, prefetch: prefetchMock }),
  usePathname: vi.fn(() => window.location.pathname),
  useSearchParams: () => new URLSearchParams(window.location.search),
}); });

function portrait(
  url: string,
  width: number,
  height: number,
  blurDataURL = 'data:image/webp;base64,UklGRg==',
) {
  return {
    url,
    width,
    height,
    blurDataURL,
    og: {
      url: `${url}.jpg`,
      width,
      height,
    },
  };
}

function image(asset: ReturnType<typeof portrait>, theme = 'default') {
  return { ...asset, theme, tags: [] };
}

const linPortrait = portrait(
  'https://cdn.daoyuan.mayuworld.com/characters/images/v1/lin.webp',
  1000,
  1250,
);
const linSecondPortrait = portrait(
  'https://cdn.daoyuan.mayuworld.com/characters/images/v1/lin-second.webp',
  900,
  1200,
);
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
  images: [image(linPortrait)],
} satisfies CharacterRecord;

const multiPortraitLin = {
  ...lin,
  images: [image(linPortrait), image(linSecondPortrait)],
} satisfies CharacterRecord;

const qiaoPortrait = portrait(
  'https://cdn.daoyuan.mayuworld.com/characters/images/v1/qiao.webp',
  900,
  1200,
);
const qiao = {
  ...lin,
  id: 2,
  name: '乔梦玉',
  aliases: ['阵天宗宗主'],
  rawText: '乔梦玉',
  images: [image(qiaoPortrait)],
} satisfies CharacterRecord;

const huoPortrait = portrait(
  'https://cdn.daoyuan.mayuworld.com/characters/images/v1/huo.webp',
  900,
  1200,
);
const huo = {
  ...lin,
  id: 3,
  name: '璃宫花火',
  aliases: [],
  rawText: '璃宫花火',
  images: [image(huoPortrait)],
} satisfies CharacterRecord;

const hanMalePortrait = portrait(
  'https://cdn.daoyuan.mayuworld.com/characters/images/v1/han-male.webp',
  800,
  1200,
  'data:image/webp;base64,bWFsZQ==',
);
const hanFemalePortrait = portrait(
  'https://cdn.daoyuan.mayuworld.com/characters/images/v1/han-female.webp',
  900,
  1200,
  'data:image/webp;base64,ZmVtYWxl',
);
const hanSpecialPortrait = portrait(
  'https://cdn.daoyuan.mayuworld.com/characters/images/v1/han-special.webp',
  720,
  1200,
  'data:image/webp;base64,c3BlY2lhbA==',
);
const han = {
  ...lin,
  id: 4,
  name: '韩立',
  aliases: [],
  affiliation: '散修',
  gender: '男',
  rawText: '韩立 散修',
  images: [image(hanMalePortrait), image(hanFemalePortrait, 'female'), image(hanSpecialPortrait, 'special')],
} satisfies CharacterRecord;

const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
    .filter((element) => element.tabIndex >= 0);
}

function linPath(version: VersionKey = 'v51') {
  return `/${version}/characters/%E6%9E%97%E8%8B%A5%E6%82%A0`;
}

function qiaoPath(version: VersionKey = 'v51') {
  return `/${version}/characters/%E4%B9%94%E6%A2%A6%E7%8E%89`;
}

function huoPath(version: VersionKey = 'v51') {
  return `/${version}/characters/%E7%92%83%E5%AE%AB%E8%8A%B1%E7%81%AB`;
}

function getCharacterMarkdownLink(name: string): HTMLAnchorElement {
  return screen.getByRole('link', { name }) as HTMLAnchorElement;
}

function setModalNavigationSession(depth: number, currentPath: string) {
  window.sessionStorage.setItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY, String(depth));
  window.sessionStorage.setItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY, currentPath);
}

function setModalNavigationSessionWithStack(depth: number, currentPath: string, pathStack: string[]) {
  window.sessionStorage.setItem(MODAL_NAVIGATION_DEPTH_STORAGE_KEY, String(depth));
  window.sessionStorage.setItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY, JSON.stringify({
    currentPath,
    pathStack,
  }));
}

function setModalNavigationPending(path: string, ageMs = 0) {
  window.sessionStorage.setItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY, path);
  window.sessionStorage.setItem(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY, String(Date.now() - ageMs));
}

function readStoredScalar(key: string): string | null {
  const raw = window.sessionStorage.getItem(key);
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (
      typeof parsed === 'object'
      && parsed !== null
      && 'data' in parsed
      && (typeof parsed.data === 'string' || typeof parsed.data === 'number')
    ) {
      return String(parsed.data);
    }
  } catch {
    // Legacy scalar fixture.
  }
  return raw;
}

function readModalNavigationSessionPath() {
  const stored = window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY);
  if (!stored) return null;
  try {
    const parsed = JSON.parse(stored) as {
      currentPath?: unknown;
      data?: { currentPath?: unknown };
    };
    if (typeof parsed.data?.currentPath === 'string') return parsed.data.currentPath;
    return typeof parsed.currentPath === 'string' ? parsed.currentPath : stored;
  } catch {
    return stored;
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

function installParentPostMessage(postMessage: Mock): void {
  Object.defineProperty(window, 'parent', {
    configurable: true,
    value: { postMessage } as unknown as Window,
  });
}

function setViewportWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: width,
  });
  window.dispatchEvent(new Event('resize'));
}

function renderShellElement({
  character = lin,
  navigationCharacters = [lin, qiao],
  version = 'v51',
  characterSequenceVersion,
  initialVersion = 'v51',
  availableVersions,
  shareLanding,
  closeToPath,
  modalRouteScope,
  backgroundSearch,
  surface = 'default',
  loreEntriesForLinks,
  children,
}: {
  character?: CharacterRecord;
  navigationCharacters?: CharacterRecord[];
  version?: VersionKey;
  characterSequenceVersion?: VersionKey;
  initialVersion?: VersionKey;
  availableVersions?: VersionKey[];
  shareLanding?: ShareLandingPayload;
  closeToPath?: import('next').Route;
  modalRouteScope?: 'changelog';
  backgroundSearch?: string;
  surface?: 'default' | 'embed';
  loreEntriesForLinks?: LoreTermLinkSource[];
  children?: ReactNode;
} = {}) {
  const sequenceVersion = characterSequenceVersion ?? version;
  const characterSequenceEntries = navigationCharacters.map((item) => ({
    version: sequenceVersion,
    name: item.name,
  }));
  const resolveRoute = modalRouteScope === 'changelog'
    ? resolveChangelogModalRoute
    : resolveGalleryModalRoute;
  const shell = (
    <CharacterModalShell
      character={character}
      version={version}
      linkableCharacters={navigationCharacters}
      loreEntriesForLinks={loreEntriesForLinks}
      availableVersions={availableVersions}
      surface={surface}
      routeAdapter={surface === 'embed' ? EMBED_MODAL_ROUTE_ADAPTER : undefined}
    />
  );

  return (
    <NuqsAdapter>
      <UserPreferencesProvider initialVersion={initialVersion}>
        <ModalInteractionProvider
          initialState={{
            variant: modalRouteScope === 'changelog' ? 'changelog' : 'gallery',
            backgroundSearch,
            closeToPath,
            characterSequenceVersion,
            characterSequenceEntries,
            shareLanding,
            resolveRoute,
          }}
        >
          {shareLanding && closeToPath ? (
            <ShareLandingInteractionInitializer state={{
              closeToPath,
              characterSequenceVersion: sequenceVersion,
              characterSequenceEntries,
              shareLanding,
            }}>
              {shell}
            </ShareLandingInteractionInitializer>
          ) : shell}
          {children}
        </ModalInteractionProvider>
      </UserPreferencesProvider>
    </NuqsAdapter>
  );
}

function renderShell(options: Parameters<typeof renderShellElement>[0] = {}) {
  return render(
    renderShellElement(options),
  );
}

function renderMissingShell({
  name = '璃宫花火',
  version = 'v49',
  availableVersions = ['v49', 'v51'],
  surface = 'default',
}: {
  name?: string;
  version?: VersionKey;
  availableVersions?: VersionKey[];
  surface?: 'default' | 'embed';
} = {}) {
  return render(
    <UserPreferencesProvider initialVersion={version}>
      <ModalInteractionProvider>
        <MissingCharacterModalShell
          name={name}
          version={version}
          availableVersions={availableVersions}
          surface={surface}
          routeAdapter={surface === 'embed' ? EMBED_MODAL_ROUTE_ADAPTER : undefined}
        />
      </ModalInteractionProvider>
    </UserPreferencesProvider>,
  );
}

function ModalInteractionSnapshot() {
  const { state } = useModalInteraction();
  return (
    <pre data-testid="modal-interaction-snapshot">
      {JSON.stringify(state)}
    </pre>
  );
}

async function waitForPreferenceHydration(expectedVersion: VersionKey = 'v51') {
  await waitFor(() => {
    expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(encodeFavoriteListPreference([]));
    expect(window.localStorage.getItem(VERSION_STORAGE_KEY)).toBe(encodeVersionPreference(expectedVersion));
  });
}

async function waitForAnimationFrames(count: number) {
  for (let index = 0; index < count; index += 1) {
    await new Promise<void>((resolve) => {
      window.requestAnimationFrame(() => resolve());
    });
  }
}

describe('CharacterModalShell', () => {
  beforeEach(async () => {
    if (
      document.documentElement.style.overflow === 'clip'
      || document.body.style.overflow === 'clip'
    ) {
      await waitForAnimationFrames(4);
    }
    backMock.mockClear();
    replaceMock.mockClear();
    pushMock.mockClear();
    prefetchMock.mockClear();
    resetPrefetchedRoutes();
    document.head.querySelectorAll('link[data-daoyuan-modal-prefetch="image"]').forEach((node) => node.remove());
    document.documentElement.style.overflow = '';
    document.body.style.pointerEvents = '';
    document.body.style.overflow = '';
    document.body.style.position = '';
    document.body.style.top = '';
    document.body.style.width = '';
    window.history.replaceState({}, '', '/v51');
    window.localStorage.clear();
    window.sessionStorage.clear();
    setViewportWidth(1024);
    if (originalParentDescriptor) {
      Object.defineProperty(window, 'parent', originalParentDescriptor);
    }
  });

  afterEach(() => {
    if (vi.isFakeTimers()) {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it('renders a dialog and closes the first modal layer with router.back', async () => {
    const user = userEvent.setup();
    window.history.pushState({}, '', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    renderShell();
    await waitForPreferenceHydration();

    expect(screen.getByRole('dialog', { name: '林若悠' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: "Close details" }));
    expect(backMock).toHaveBeenCalledTimes(1);
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('closes a share-entry modal by replacing to the clean gallery route', async () => {
    const user = userEvent.setup();
    const restoreHistoryLength = mockHistoryLength(4);
    window.history.replaceState({}, '', '/share/frag123xyz');

    try {
      renderShell({ closeToPath: '/v51' });
      await waitForPreferenceHydration();

      await user.click(screen.getByRole('button', { name: "Close details" }));

      expect(replaceMock).toHaveBeenCalledWith('/v51');
      expect(backMock).not.toHaveBeenCalled();
    } finally {
      restoreHistoryLength();
    }
  });

  it('does not read persisted modal navigation depth into the initial render output', () => {
    window.history.replaceState({}, '', linPath());
    setModalNavigationSession(1, linPath());
    const getItemSpy = vi.spyOn(window.sessionStorage.__proto__, 'getItem');

    try {
      const markup = renderToString(renderShellElement({ characterSequenceVersion: 'v51' }));

      expect(markup).not.toContain("Return to the previous item");
      expect(getItemSpy).not.toHaveBeenCalledWith(MODAL_NAVIGATION_DEPTH_STORAGE_KEY);
    } finally {
      getItemSpy.mockRestore();
    }
  });

  it('makes favorite and share actions work inside the route dialog', async () => {
    const user = userEvent.setup();
    renderShell();
    await waitForPreferenceHydration();
    const dialog = screen.getByRole('dialog', { name: '林若悠' });
    await user.click(within(dialog).getByRole('button', { name: "Add 林若悠 to favorites" }));
    expect(within(dialog).getByRole('button', { name: "Remove 林若悠 from favorites" })).toHaveAttribute('aria-pressed', 'true');
    expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(encodeFavoriteListPreference(['林若悠']));
    await user.click(within(dialog).getByRole('button', { name: "Share" }));
    expect(await screen.findByRole('heading', { name: "Share 林若悠" })).toBeInTheDocument();
  });

  it.each(['default', 'embed'] as const)('keeps mobile actions usable and returns menu focus in %s', async (surface) => {
    setViewportWidth(390);
    renderShell({ surface });
    await waitForPreferenceHydration();
    const dialog = screen.getByRole('dialog', { name: '林若悠' });
    const more = within(dialog).getByRole('button', { name: "More actions" });
    expect(within(dialog).getByRole('button', { name: "Applaud 林若悠" })).toBeInTheDocument();
    if (surface === 'embed') {
      expect(within(dialog).getByRole('link', { name: "Open in Daoyuan WIKI" })).toHaveAttribute('href', linPath());
    }
    fireEvent.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(within(dialog).getByRole('button', { name: "Add 林若悠 to favorites" }));
    expect(within(dialog).getByRole('button', { name: "Remove 林若悠 from favorites" })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    expect(more).toHaveFocus();
    expect(dialog).toBeInTheDocument();
    expect(backMock).not.toHaveBeenCalled();
  });



  it('uses portrait query for modal media, preview, and URL replacement', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female');

    renderShell({
      character: han,
      navigationCharacters: [han],
      version: 'v52',
      initialVersion: 'v52',
    });
    await waitForPreferenceHydration('v52');

    expect(screen.getByRole('img', { name: '韩立' })).toHaveAttribute('src', hanFemalePortrait.url);

    await user.click(screen.getByRole('img', { name: '韩立' }));
    const preview = screen.getByRole('dialog', { name: "韩立 image preview" });
    expect(within(preview).getByRole('img', { name: '韩立' })).toHaveAttribute('src', hanFemalePortrait.url);

    await user.click(screen.getByRole('button', { name: "Close preview" }));
    // The overlay stays mounted for its exit animation before unmounting.
    expect(screen.getByRole('dialog', { name: "韩立 image preview" })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: "韩立 image preview" })).not.toBeInTheDocument();
    });
    await user.click(screen.getByRole('switch', { name: "Use female portrait" }));

    await waitFor(() => {
      expect(window.location.search).toBe('?portrait=male');
    });
    expect(screen.getByRole('img', { name: '韩立' })).toHaveAttribute('src', hanMalePortrait.url);
  });

  it('uses special before female when both global preferences are enabled', async () => {
    window.localStorage.setItem(PORTRAIT_STORAGE_KEY, JSON.stringify({
      schemaVersion: 3,
      data: { female: true, special: true },
    }));
    window.history.replaceState({}, '', '/v52/characters/%E9%9F%A9%E7%AB%8B');

    renderShell({
      character: han,
      navigationCharacters: [han],
      version: 'v52',
      initialVersion: 'v52',
    });
    await waitForPreferenceHydration('v52');

    await waitFor(() => {
      expect(screen.getByRole('img', { name: '韩立' })).toHaveAttribute('src', hanSpecialPortrait.url);
      expect(window.location.search).toBe('?portrait=special');
    });
  });

  it('presents a prefetched backing before starting the switched original', async () => {
    const malePortrait = portrait(
      'https://cdn.daoyuan.mayuworld.com/characters/images/v1/handoff-prefetch-male.image.0123456789.webp',
      900,
      1200,
    );
    const femalePortrait = portrait(
      'https://cdn.daoyuan.mayuworld.com/characters/images/v1/handoff-prefetch-female.image.123456789a.webp',
      900,
      1200,
    );
    const specialPortrait = portrait(
      'https://cdn.daoyuan.mayuworld.com/characters/images/v1/handoff-prefetch-special.image.23456789ab.webp',
      900,
      1200,
    );
    const character = {
      ...han,
      id: 73,
      name: '缩略图接管',
      images: [image(malePortrait), image(femalePortrait, 'female'), image(specialPortrait, 'special')],
    } satisfies CharacterRecord;
    const prefetchedImages: PrefetchImage[] = [];

    class PrefetchImage {
      decoding = 'auto';
      fetchPriority = 'auto';
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      sizes = '';
      src = '';
      srcset = '';
      decode = vi.fn(async () => undefined);

      get currentSrc() {
        return this.src ? new URL(this.src, window.location.href).href : '';
      }

      constructor() {
        prefetchedImages.push(this);
      }
    }

    const imageConstructorMock = vi.spyOn(window, 'Image').mockImplementation(function MockImage() {
      return new PrefetchImage() as unknown as HTMLImageElement;
    });

    try {
      renderShell({
        character,
        navigationCharacters: [character],
        version: 'v52',
        initialVersion: 'v52',
      });
      await waitForPreferenceHydration('v52');
      await waitFor(() => {
        expect(prefetchedImages).toHaveLength(1);
      });

      const maleThumbnail = prefetchedImages[0];
      expect(maleThumbnail.src).toContain('handoff-prefetch-male.image.0123456789.webp');

      await act(async () => {
        maleThumbnail.onload?.();
      });
      await waitFor(() => {
        expect(prefetchedImages).toHaveLength(2);
      });

      const femaleThumbnail = prefetchedImages[1];
      expect(femaleThumbnail.src).toContain('handoff-prefetch-female.image.123456789a.webp');

      await act(async () => {
        femaleThumbnail.onload?.();
      });
      await waitFor(() => {
        expect(prefetchedImages).toHaveLength(3);
      });
      expect(prefetchedImages[2]?.src).toContain('handoff-prefetch-special.image.23456789ab.webp');
      vi.useFakeTimers();
      fireEvent.click(screen.getByRole('switch', { name: "Use female portrait" }));

      const backing = screen.getByRole('img', {
        name: character.name,
      }) as HTMLImageElement;
      expect(backing.src).toContain('handoff-prefetch-female.image.123456789a.webp');
      expect(backing).not.toHaveAttribute('src', femalePortrait.url);

      act(() => vi.runOnlyPendingTimers());
      const original = screen.getByRole('img', { name: character.name });
      expect(original).toHaveAttribute('src', femalePortrait.url);
    } finally {
      for (const image of prefetchedImages) image.onerror?.();
      imageConstructorMock.mockRestore();
    }
  });

  it('keeps the compact mobile details anchor when switching portrait variants', async () => {
    const user = userEvent.setup();
    setViewportWidth(390);
    renderShell({
      character: han,
      navigationCharacters: [han],
      version: 'v52',
      initialVersion: 'v52',
    });
    await waitForPreferenceHydration('v52');

    const dialog = screen.getByRole('dialog', { name: '韩立' });
    const content = dialog.querySelector<HTMLDivElement>('.c-character-modal__content');
    if (!content) throw new Error('Expected mobile modal content');

    fireEvent.click(screen.getByRole('button', { name: "Expand details" }));
    content.scrollTop = 28;

    await user.click(screen.getByRole('switch', { name: "Use female portrait" }));

    expect(content.scrollTop).toBe(28);
    expect(window.location.search).toBe('?portrait=female');
    expect(screen.getByRole('img', { name: '韩立' })).toHaveAttribute('src', hanFemalePortrait.url);
    // Mobile tap feedback commits after the next paint; keep that update inside act.
    await act(async () => {
      await waitForAnimationFrames(2);
    });
  });

  it('switches directly to the keyed portrait', async () => {
    const user = userEvent.setup();
    renderShell({
      character: han,
      navigationCharacters: [han],
      version: 'v52',
      initialVersion: 'v52',
    });
    await waitForPreferenceHydration('v52');

    await user.click(screen.getByRole('switch', { name: "Use female portrait" }));

    expect(screen.getByRole('img', { name: '韩立' })).toHaveAttribute('src', hanFemalePortrait.url);
  });

  it('opens the fullscreen preview when clicking the modal large image', async () => {
    const user = userEvent.setup();
    renderShell();
    await waitForPreferenceHydration();

    await user.click(screen.getByRole('img', { name: '林若悠' }));

    expect(screen.getByRole('dialog', { name: "林若悠 image preview" })).toBeInTheDocument();
  });

  it('snaps the mobile modal to the compact details anchor', async () => {
    setViewportWidth(390);
    renderShell();
    await waitForPreferenceHydration();

    const dialog = screen.getByRole('dialog', { name: '林若悠' });
    const content = dialog.querySelector<HTMLDivElement>('.c-character-modal__content');
    const summary = dialog.querySelector<HTMLDivElement>('.c-character-modal__summary');
    if (!content || !summary) throw new Error('Expected mobile modal content and summary');

    Object.defineProperty(summary, 'offsetHeight', { configurable: true, value: 20 });
    Object.defineProperty(content, 'clientHeight', { configurable: true, value: 4 });
    fireEvent.touchStart(dialog, { touches: [{ clientX: 220, clientY: 260 }] });
    const touchMoveResult = fireEvent.touchMove(dialog, {
      cancelable: true,
      touches: [{ clientX: 220, clientY: 240 }],
    });

    expect(touchMoveResult).toBe(false);
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: "Expand details" })).not.toBeInTheDocument();
      expect(content.scrollTop).toBe(20);
    });
  });

  it('restores the mobile modal to the full image anchor without a stale scroll frame', async () => {
    setViewportWidth(390);
    renderShell();
    await waitForPreferenceHydration();

    const dialog = screen.getByRole('dialog', { name: '林若悠' });
    const content = dialog.querySelector<HTMLDivElement>('.c-character-modal__content');
    if (!content) throw new Error('Expected mobile modal content');

    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole('button', { name: "Expand details" }));
      act(() => {
        vi.advanceTimersByTime(840);
      });

      content.scrollTop = 1;
      fireEvent.touchStart(dialog, { touches: [{ clientX: 220, clientY: 220 }] });
      const touchMoveResult = fireEvent.touchMove(dialog, {
        cancelable: true,
        touches: [{ clientX: 220, clientY: 246 }],
      });

      expect(touchMoveResult).toBe(false);
      expect(content.scrollTop).toBe(0);
      expect(screen.getByRole('button', { name: "Expand details" })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('closes an open shared message popover when mobile returns to the large image anchor', async () => {
    setViewportWidth(390);
    renderShell({
      shareLanding: {
        name: '林若悠',
        version: 'v51',
        rev: 2,
        fragment: '功法/能力：空明幻体',
        message: '这段很关键',
      },
    });
    await waitForPreferenceHydration();

    const dialog = screen.getByRole('dialog', { name: '林若悠' });
    const content = dialog.querySelector<HTMLDivElement>('.c-character-modal__content');
    if (!content) throw new Error('Expected mobile modal content');

    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole('button', { name: "Expand details" }));
      act(() => {
        vi.advanceTimersByTime(840);
      });

      const highlight = document.querySelector('.c-shared-fragment-highlight');
      if (!(highlight instanceof HTMLElement)) {
        throw new Error('Expected shared fragment highlight');
      }

      fireEvent.click(within(highlight).getByRole('button', { name: "View share comment" }));
      expect(document.body.querySelector('.c-shared-message-popover')).toHaveTextContent('这段很关键');

      content.scrollTop = 1;
      fireEvent.touchStart(dialog, { touches: [{ clientX: 220, clientY: 220 }] });
      fireEvent.touchMove(dialog, {
        cancelable: true,
        touches: [{ clientX: 220, clientY: 246 }],
      });

      expect(document.body.querySelector('.c-shared-message-popover')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('requires a new pull from the top before restoring the mobile modal', async () => {
    setViewportWidth(390);
    renderShell();
    await waitForPreferenceHydration();

    const dialog = screen.getByRole('dialog', { name: '林若悠' });
    const content = dialog.querySelector<HTMLDivElement>('.c-character-modal__content');
    if (!content) throw new Error('Expected mobile modal content');

    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole('button', { name: "Expand details" }));
      act(() => {
        vi.advanceTimersByTime(840);
      });

      content.scrollTop = 188;
      fireEvent.touchStart(dialog, { touches: [{ clientX: 220, clientY: 220 }] });
      const touchMoveResult = fireEvent.touchMove(dialog, {
        cancelable: true,
        touches: [{ clientX: 220, clientY: 520 }],
      });

      expect(touchMoveResult).toBe(true);
      expect(content.scrollTop).toBe(188);
      expect(screen.queryByRole('button', { name: "Expand details" })).not.toBeInTheDocument();

      content.scrollTop = 0;
      fireEvent.scroll(content);
      expect(screen.queryByRole('button', { name: "Expand details" })).not.toBeInTheDocument();
      fireEvent.touchEnd(dialog);

      fireEvent.touchStart(dialog, { touches: [{ clientX: 220, clientY: 220 }] });
      const boundaryPullResult = fireEvent.touchMove(dialog, {
        cancelable: true,
        touches: [{ clientX: 220, clientY: 246 }],
      });

      expect(boundaryPullResult).toBe(false);
      expect(content.scrollTop).toBe(0);
      expect(screen.getByRole('button', { name: "Expand details" })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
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

  it('closes an open term popover on Escape without closing the parent modal', async () => {
    const user = userEvent.setup();
    window.history.pushState({}, '', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    renderShell({
      character: {
        ...lin,
        rawText: '相关：东极青木域',
      },
      navigationCharacters: [
        lin,
        {
          ...qiao,
          id: 9,
          name: '苏琉璃',
          aliases: ['东极青木域'],
        },
      ],
      loreEntriesForLinks: [
        {
          id: 89,
          category: '地点',
          title: '东极青木域',
          keys: [],
        },
      ],
    });
    await waitForPreferenceHydration();

    await user.click(screen.getByRole('link', { name: '东极青木域' }));
    expect(document.querySelector('dao-term-popover')).not.toBeNull();

    await user.keyboard('{Escape}');

    expect(document.querySelector('dao-term-popover')).toBeNull();
    expect(screen.getByRole('dialog', { name: '林若悠' })).toBeInTheDocument();
    expect(backMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  describe.each([
    { name: '林若悠', version: 'v51' as const, path: linPath(), renderModal: renderShell },
    { name: '璃宫花火', version: 'v49' as const, path: huoPath('v49'), renderModal: renderMissingShell },
  ])('$name Escape ownership', ({ name, version, path, renderModal }) => {
    it.each(['prevented', 'open popover'] as const)('leaves the modal open when Escape is %s', async (owner) => {
      window.history.pushState({}, '', path);
      renderModal();
      await waitForPreferenceHydration(version);
      const preventEscape = (event: KeyboardEvent) => event.preventDefault();
      const popover = document.createElement('dao-term-popover');
      if (owner === 'prevented') document.addEventListener('keydown', preventEscape, true);
      else {
        popover.setAttribute('data-dao-term-popover-open', 'true');
        document.body.append(popover);
      }
      try {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        expect(backMock).not.toHaveBeenCalled();
        expect(replaceMock).not.toHaveBeenCalled();
        expect(screen.getByRole('dialog', { name })).toBeInTheDocument();
      } finally {
        document.removeEventListener('keydown', preventEscape, true);
        popover.remove();
      }
    });
  });

  it('falls back to the route version path when the modal has no prior history entry', async () => {
    const user = userEvent.setup();
    const restoreHistoryLength = mockHistoryLength(1);

    try {
      window.history.replaceState({}, '', '/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
      renderShell({ version: 'v49', initialVersion: 'v51' });
      await waitForPreferenceHydration('v51');

      await user.click(screen.getByRole('button', { name: "Close details" }));

      expect(backMock).not.toHaveBeenCalled();
      expect(replaceMock).toHaveBeenCalledWith('/v49');
    } finally {
      restoreHistoryLength();
    }
  });

  it('replaces previous and next route navigation through canonical clean character paths without modal return depth', async () => {
    const user = userEvent.setup();
    window.history.replaceState(
      {},
      '',
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?foo=bar&name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&shareExpired=1&share=frag123xyz&fragment=old&message=hello&rev=2',
    );
    const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    await user.click(screen.getAllByRole('button', { name: "Next character" })[0]);
    expect(replaceMock).toHaveBeenLastCalledWith(qiaoPath(), MODAL_NAVIGATION_OPTIONS);
    expect(pushMock).not.toHaveBeenCalled();
    expect(replaceMock.mock.calls.at(-1)?.[0]).not.toContain('share');
    expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
    expect(readModalNavigationSessionPath()).toBeNull();

    pushMock.mockClear();
    replaceMock.mockClear();
    firstRender.unmount();
    window.history.replaceState({}, '', `${qiaoPath()}?foo=bar`);
    renderShell({ character: qiao, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    await user.click(screen.getAllByRole('button', { name: "Previous character" })[0]);
    expect(replaceMock).toHaveBeenLastCalledWith(linPath(), MODAL_NAVIGATION_OPTIONS);
    expect(pushMock).not.toHaveBeenCalled();
    expect(replaceMock.mock.calls.at(-1)?.[0]).not.toContain('share');
    expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
    expect(readModalNavigationSessionPath()).toBeNull();
  });

  it('routes changelog-scoped previous and next navigation through the changelog modal path without modal query', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', linPath());
    renderShell({ character: lin, navigationCharacters: [lin, qiao], modalRouteScope: 'changelog' });
    await waitForPreferenceHydration();

    await user.click(screen.getAllByRole('button', { name: "Next character" })[0]);

    expect(replaceMock).toHaveBeenLastCalledWith('/modal/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89', MODAL_NAVIGATION_OPTIONS);
    expect(replaceMock.mock.calls.at(-1)?.[0]).not.toContain('modalVersion');
  });

  it('prefetches adjacent modal routes only after navigation-button intent without preloading portraits', async () => {
    renderShell({ character: lin, navigationCharacters: [huo, lin, qiao] });
    await waitForPreferenceHydration();

    expect(prefetchMock).not.toHaveBeenCalled();

    fireEvent.mouseEnter(screen.getByRole('button', { name: "Previous character" }));
    expect(prefetchMock).toHaveBeenCalledWith(huoPath(), { kind: 'full', onInvalidate: expect.any(Function) });
    expect(prefetchMock).not.toHaveBeenCalledWith(qiaoPath(), expect.anything());

    fireEvent.touchStart(screen.getByRole('button', { name: "Next character" }));
    expect(prefetchMock).toHaveBeenCalledWith(qiaoPath(), { kind: 'full', onInvalidate: expect.any(Function) });
    expect(prefetchMock).not.toHaveBeenCalledWith(linPath(), expect.anything());
    expect(document.head.querySelector('link[rel="preload"][as="image"]')).toBeNull();
  });

  it('does not enable sequential character navigation or adjacent prefetch in embed mode even with a sequence context', async () => {
    renderShell({
      character: lin,
      navigationCharacters: [huo, lin, qiao],
      surface: 'embed',
    });
    await waitForPreferenceHydration();

    expect(prefetchMock).not.toHaveBeenCalled();
    expect(document.head.querySelector('link[rel="preload"][as="image"]')).toBeNull();
    expect(screen.queryByRole('button', { name: "Previous character" })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Next character" })).not.toBeInTheDocument();
  });

  it('renders a WIKI hyperlink to the canonical character path in embed mode', async () => {
    renderShell({ character: lin, surface: 'embed' });
    await waitForPreferenceHydration();

    const wikiLinks = screen.getAllByRole('link', { name: "Open in Daoyuan WIKI" });
    expect(wikiLinks.length).toBeGreaterThanOrEqual(1);
    for (const link of wikiLinks) {
      expect(link).toHaveAttribute('href', linPath());
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
  });

  it('does not render a WIKI hyperlink outside embed mode', async () => {
    renderShell({ character: lin });
    await waitForPreferenceHydration();

    expect(screen.queryByRole('link', { name: "Open in Daoyuan WIKI" })).toBeNull();
  });

  it('cleans all query parameters from modal route paths', () => {
    expect(cleanModalRoutePath('/v51/characters/林?foo=bar&share=x')).toBe('/v51/characters/林');
    expect(cleanModalRoutePath('/v51/characters/林?foo=bar&modalVersion=v49&modalSequenceVersion=v51&name=林&version=v49&shareExpired=1&fragment=a&message=b&rev=2&baz=qux')).toBe(
      '/v51/characters/林',
    );
  });

  it('disables previous and next route navigation when only one character is available', async () => {
    renderShell({ navigationCharacters: [lin] });
    await waitForPreferenceHydration();

    for (const button of screen.getAllByRole('button', { name: "Previous character" })) {
      expect(button).toBeDisabled();
    }
    for (const button of screen.getAllByRole('button', { name: "Next character" })) {
      expect(button).toBeDisabled();
    }
  });

  it('enables previous and next route navigation when the current character is missing from the navigation list, fallback to first/last respectively', async () => {
    const user = userEvent.setup();
    renderShell({ character: lin, navigationCharacters: [qiao, { ...qiao, id: 3, name: '苏媚', aliases: [] }] });
    await waitForPreferenceHydration();

    for (const button of screen.getAllByRole('button', { name: "Previous character" })) {
      expect(button).not.toBeDisabled();
    }
    for (const button of screen.getAllByRole('button', { name: "Next character" })) {
      expect(button).not.toBeDisabled();
    }

    const nextButtons = screen.getAllByRole('button', { name: "Next character" });
    await user.click(nextButtons[0]);
    expect(replaceMock).toHaveBeenLastCalledWith(qiaoPath(), MODAL_NAVIGATION_OPTIONS);
  });

  it('focuses the close button after render', async () => {
    renderShell();
    await waitForPreferenceHydration();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: "Close details" })).toHaveFocus();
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

      expect(screen.getByRole('button', { name: "Share" })).toHaveFocus();
    } finally {
      outside.remove();
    }
  });

  it('keeps desktop previous and next controls reachable inside the modal focus trap', async () => {
    const user = userEvent.setup();
    renderShell();
    await waitForPreferenceHydration();
    const dialog = screen.getByRole('dialog', { name: '林若悠' });
    getFocusableElements(dialog).at(-1)!.focus();
    await user.tab();
    expect(screen.getByRole('button', { name: "Previous character" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: "Next character" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: "Share" })).toHaveFocus();
  });

  it('keeps desktop navigation controls out of the mobile accessibility tree', async () => {
    setViewportWidth(390);
    renderShell();
    await waitForPreferenceHydration();
    expect(screen.queryByRole('button', { name: "Previous character" })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Next character" })).not.toBeInTheDocument();
  });

  it('returns focus to the last dialog control when Shift+Tab starts outside the modal', async () => {
    const outside = document.createElement('button');
    outside.type = 'button';
    outside.textContent = 'Outside';
    document.body.appendChild(outside);

    try {
      renderShell();
      await waitForPreferenceHydration();

      const last = screen.getByRole('button', { name: "Next character" });

      outside.focus();
      fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });

      expect(last).toHaveFocus();
    } finally {
      outside.remove();
    }
  });

  it('locks page scroll without moving the body into fixed positioning', async () => {
    document.documentElement.style.overflow = 'scroll';
    document.body.style.overflow = 'auto';
    document.body.style.position = 'relative';
    document.body.style.top = '1rem';
    document.body.style.width = '80%';
    const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    try {
      const { unmount } = renderShell();
      await waitForPreferenceHydration();

      await waitFor(() => {
        expect(document.documentElement.style.overflow).toBe('clip');
        expect(document.body.style.overflow).toBe('clip');
      });
      expect(document.body.style.position).toBe('relative');
      expect(document.body.style.top).toBe('1rem');
      expect(document.body.style.width).toBe('80%');

      unmount();

      await waitFor(() => {
        expect(document.documentElement.style.overflow).toBe('scroll');
        expect(document.body.style.overflow).toBe('auto');
      });
      expect(document.body.style.position).toBe('relative');
      expect(document.body.style.top).toBe('1rem');
      expect(document.body.style.width).toBe('80%');
      expect(scrollToSpy).not.toHaveBeenCalled();
    } finally {
      scrollToSpy.mockRestore();
    }
  });

  it('uses the same non-positioning page scroll lock for missing-character modals', async () => {
    document.body.style.position = 'relative';
    document.body.style.top = '1rem';

    const { unmount } = renderMissingShell();
    await waitForPreferenceHydration('v49');

    await waitFor(() => {
      expect(document.documentElement.style.overflow).toBe('clip');
      expect(document.body.style.overflow).toBe('clip');
    });
    expect(document.body.style.position).toBe('relative');
    expect(document.body.style.top).toBe('1rem');

    unmount();

    await waitFor(() => {
      expect(document.documentElement.style.overflow).toBe('');
      expect(document.body.style.overflow).toBe('');
    });
    expect(document.body.style.position).toBe('relative');
    expect(document.body.style.top).toBe('1rem');
  });

  it('traps Tab inside missing-character modals', async () => {
    const outside = document.createElement('button');
    outside.type = 'button';
    outside.textContent = 'Outside';
    document.body.appendChild(outside);

    try {
      renderMissingShell();
      await waitForPreferenceHydration('v49');

      const dialog = screen.getByRole('dialog', { name: '璃宫花火' });
      const focusable = getFocusableElements(dialog);
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) throw new Error('Expected focusable controls in missing-character modal');

      outside.focus();
      fireEvent.keyDown(document, { key: 'Tab' });
      expect(first).toHaveFocus();

      outside.focus();
      fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
      expect(last).toHaveFocus();
    } finally {
      outside.remove();
    }
  });

  it('restores opener focus after a missing-character modal unmounts', async () => {
    const opener = document.createElement('button');
    opener.type = 'button';
    opener.textContent = 'Open modal';
    document.body.appendChild(opener);
    opener.focus();

    try {
      const { unmount } = renderMissingShell();
      await waitForPreferenceHydration('v49');

      expect(screen.getByRole('button', { name: "Close details" })).toHaveFocus();

      unmount();

      await waitFor(() => {
        expect(opener).toHaveFocus();
      });
    } finally {
      opener.remove();
    }
  });

  it('preserves linked modal depth and back affordance for missing-character modals', async () => {
    const user = userEvent.setup();
    const goSpy = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    const missingPath = huoPath('v49');
    window.history.replaceState({}, '', missingPath);
    setModalNavigationSessionWithStack(1, missingPath, [linPath(), missingPath]);
    setModalNavigationPending(missingPath);

    try {
      renderMissingShell({ version: 'v49' });
      await waitForPreferenceHydration('v49');

      await waitFor(() => {
        expect(screen.getByRole('button', { name: "Return to the previous item" })).toBeInTheDocument();
        expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
        expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getByRole('button', { name: "Return to the previous item" }));

      expect(backMock).toHaveBeenCalledTimes(1);
      expect(goSpy).not.toHaveBeenCalled();
      expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('0');
      expect(readModalNavigationSessionPath()).toBe(linPath());
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(linPath());
    } finally {
      goSpy.mockRestore();
    }
  });

  it('delegates missing-character embed close without navigating the iframe', async () => {
    const user = userEvent.setup();
    const postMessage = vi.fn();
    installParentPostMessage(postMessage);

    renderMissingShell({ version: 'v49', surface: 'embed' });
    await waitForPreferenceHydration('v49');

    await user.click(screen.getByRole('button', { name: "Close details" }));

    expect(postMessage).toHaveBeenCalledWith(
      encodeDaoyuanEmbedMessage(createEmbedCloseMessage()),
      '*',
    );
    expect(backMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('keeps the close and scroll effect stable when provider preferences hydrate from localStorage', async () => {
    window.localStorage.setItem(VERSION_STORAGE_KEY, JSON.stringify('v49'));
    const opener = document.createElement('button');
    opener.type = 'button';
    opener.textContent = 'Open modal';
    document.body.appendChild(opener);
    opener.focus();
    const openerFocusSpy = vi.spyOn(opener, 'focus');

    try {
      renderShell({ version: 'v51', initialVersion: 'v51' });

      await waitFor(() => {
        expect(screen.getByRole('button', { name: "Close details" })).toHaveFocus();
      });
      await waitForPreferenceHydration('v49');

      expect(openerFocusSpy).not.toHaveBeenCalled();
      expect(document.documentElement.style.overflow).toBe('clip');
      expect(document.body.style.overflow).toBe('clip');
      expect(document.body.style.position).toBe('');
      expect(document.body.style.top).toBe('');
      expect(document.body.style.width).toBe('');
    } finally {
      openerFocusSpy.mockRestore();
      opener.remove();
    }
  });

  it('does not restore opener focus during StrictMode modal effect replay', async () => {
    const opener = document.createElement('button');
    opener.type = 'button';
    opener.textContent = 'Open modal';
    document.body.appendChild(opener);
    opener.focus();
    const openerFocusSpy = vi.spyOn(opener, 'focus');

    try {
      render(
        <StrictMode>
          {renderShellElement()}
        </StrictMode>,
      );

      await waitFor(() => {
        expect(screen.getByRole('button', { name: "Close details" })).toHaveFocus();
      });
      await waitForPreferenceHydration();

      expect(openerFocusSpy).not.toHaveBeenCalled();
      expect(document.documentElement.style.overflow).toBe('clip');
      expect(document.body.style.overflow).toBe('clip');
    } finally {
      openerFocusSpy.mockRestore();
      opener.remove();
    }
  });

  it('keeps accidental window scroll pinned while the modal is mounted', async () => {
    let scrollY = 240;
    const originalScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY');
    const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation((options?: ScrollToOptions | number, y?: number) => {
      if (typeof options === 'number') {
        scrollY = typeof y === 'number' ? y : scrollY;
        return;
      }
      if (typeof options?.top === 'number') {
        scrollY = options.top;
      }
    });

    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      get: () => scrollY,
    });

    try {
      renderShell();
      await waitForPreferenceHydration();
      scrollToSpy.mockClear();

      scrollY = 252;
      window.dispatchEvent(new Event('scroll'));

      await waitFor(() => {
        expect(scrollToSpy).toHaveBeenCalledWith({ top: 240, left: window.scrollX, behavior: 'instant' });
      });
      expect(scrollY).toBe(240);
    } finally {
      scrollToSpy.mockRestore();
      if (originalScrollY) {
        Object.defineProperty(window, 'scrollY', originalScrollY);
      }
    }
  });

  it('restores page scroll after overlapping route modal locks unmount together', async () => {
    const rendered = renderShell({
      characterSequenceVersion: 'v51',
      children: <CharacterModalShell character={qiao} version="v51" linkableCharacters={[lin, qiao]} surface="default" />,
    });
    await waitForPreferenceHydration();

    await waitFor(() => {
      expect(document.documentElement.style.overflow).toBe('clip');
      expect(document.body.style.overflow).toBe('clip');
    });

    rendered.unmount();

    await waitFor(() => {
      expect(document.documentElement.style.overflow).toBe('');
      expect(document.body.style.overflow).toBe('');
    });
  });

  it('replaces version changes without preserving share query or modal return depth', async () => {
    const user = userEvent.setup();
    window.history.replaceState(
      {},
      '',
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?foo=bar&share=frag123xyz&fragment=old',
    );
    renderShell();
    await waitForPreferenceHydration();

    await user.click(screen.getByRole('combobox', { name: "Detail version" }));
    await user.click(await screen.findByRole('option', { name: '4.9' }));

    expect(replaceMock).toHaveBeenCalledWith(linPath('v49'), MODAL_NAVIGATION_OPTIONS);
    expect(pushMock).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(VERSION_STORAGE_KEY)).toBe(encodeVersionPreference('v51'));
    expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
    expect(readModalNavigationSessionPath()).toBeNull();
    const replacedPath = replaceMock.mock.calls.at(-1)?.[0];
    expect(replacedPath).not.toContain('share');
    expect(replacedPath).not.toContain('fragment');
    await waitFor(() => {
      expect(screen.queryByRole('option', { name: '4.9' })).not.toBeInTheDocument();
    });
  });

  it('keeps gallery background filters out of canonical version-change routes', async () => {
    const user = userEvent.setup();
    renderShell({
      backgroundSearch: '?q=%E6%9E%97&gender=%E5%A5%B3&share=x&fragment=y',
    });
    await waitForPreferenceHydration();

    await user.click(screen.getByRole('combobox', { name: "Detail version" }));
    await user.click(await screen.findByRole('option', { name: '4.9' }));

    expect(replaceMock).toHaveBeenCalledWith(
      linPath('v49'),
      MODAL_NAVIGATION_OPTIONS,
    );
  });

  it('clears provider share context when changing versions inside the modal', async () => {
    const user = userEvent.setup();
    render(
      <NuqsAdapter>
        <UserPreferencesProvider initialVersion="v51">
          <ModalInteractionProvider
            initialState={{
              variant: 'gallery',
              characterSequenceVersion: 'v51',
              characterSequenceEntries: [
                { version: 'v51', name: lin.name },
                { version: 'v51', name: qiao.name },
              ],
              shareLanding: {
                name: lin.name,
                version: 'v51',
                rev: 2,
                fragment: '功法/能力：空明幻体',
                message: '这段很关键',
              },
              resolveRoute: resolveGalleryModalRoute,
            }}
          >
            <CharacterModalShell
              character={lin}
              version="v51"
              linkableCharacters={[lin, qiao]}
              availableVersions={['v49', 'v51']}
              surface="default"
            />
            <ModalInteractionSnapshot />
          </ModalInteractionProvider>
        </UserPreferencesProvider>
      </NuqsAdapter>,
    );
    await waitForPreferenceHydration();

    expect(screen.getByTestId('modal-interaction-snapshot')).toHaveTextContent('shareLanding');

    await user.click(screen.getByRole('combobox', { name: "Detail version" }));
    await user.click(await screen.findByRole('option', { name: '4.9' }));

    expect(replaceMock).toHaveBeenCalledWith(linPath('v49'), MODAL_NAVIGATION_OPTIONS);
    expect(screen.getByTestId('modal-interaction-snapshot')).not.toHaveTextContent('shareLanding');
  });

  it('detours share-entry character navigation through the clean gallery background', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/share/frag123xyz');
    renderShell({
      character: lin,
      navigationCharacters: [lin, qiao],
      version: 'v51',
      characterSequenceVersion: 'v51',
      closeToPath: '/v51',
      shareLanding: {
        name: lin.name,
        version: 'v51',
        rev: 2,
        fragment: '功法/能力：空明幻体',
        message: '这段很关键',
      },
    });
    await waitForPreferenceHydration();

    await user.click(screen.getAllByRole('button', { name: "Next character" })[0]);

    expect(replaceMock).toHaveBeenCalledWith('/v51');
    expect(consumeShareModalPendingTarget()).toBe('/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89');
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('routes changelog-scoped version changes through the changelog modal path without modal query', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', linPath());
    renderShell({
      character: lin,
      navigationCharacters: [lin, qiao],
      version: 'v51',
      availableVersions: ['v49', 'v51'],
      modalRouteScope: 'changelog',
    });
    await waitForPreferenceHydration();

    await user.click(screen.getByRole('combobox', { name: "Detail version" }));
    await user.click(await screen.findByRole('option', { name: '4.9' }));

    expect(replaceMock).toHaveBeenLastCalledWith('/modal/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', MODAL_NAVIGATION_OPTIONS);
    expect(replaceMock.mock.calls.at(-1)?.[0]).not.toContain('modalVersion');
    expect(replaceMock.mock.calls.at(-1)?.[0]).not.toContain('modalSequenceVersion');
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('keeps previous and next navigation on the modal sequence version after a local version change', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', linPath());
    const rendered = renderShell({ character: lin, navigationCharacters: [lin, qiao], version: 'v51' });
    await waitForPreferenceHydration();

    await user.click(screen.getByRole('combobox', { name: "Detail version" }));
    await user.click(await screen.findByRole('option', { name: '4.9' }));
    expect(replaceMock).toHaveBeenLastCalledWith(linPath('v49'), MODAL_NAVIGATION_OPTIONS);

    replaceMock.mockClear();
    rendered.unmount();
    window.history.replaceState({}, '', '/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    renderShell({ character: lin, navigationCharacters: [lin, qiao], version: 'v49', characterSequenceVersion: 'v51' });
    await waitForPreferenceHydration();

    await user.click(screen.getAllByRole('button', { name: "Next character" })[0]);

    expect(replaceMock).toHaveBeenCalledWith(qiaoPath(), MODAL_NAVIGATION_OPTIONS);
    expect(replaceMock.mock.calls.at(-1)?.[0]).not.toContain('modalVersion=v49');
    expect(replaceMock).not.toHaveBeenCalledWith(qiaoPath('v49'), MODAL_NAVIGATION_OPTIONS);
    expect(pushMock).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(VERSION_STORAGE_KEY)).toBe(encodeVersionPreference('v51'));
  });

  it('lets linked character navigation inherit the current modal version after a local version change', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', `${linPath()}?foo=bar`);
    const rendered = renderShell({
      character: {
        ...lin,
        rawText: '相关人物：阵天宗宗主',
      },
      navigationCharacters: [lin, qiao],
      version: 'v51',
      characterSequenceVersion: 'v51',
    });
    await waitForPreferenceHydration();

    await user.click(screen.getByRole('combobox', { name: "Detail version" }));
    await user.click(await screen.findByRole('option', { name: '4.9' }));
    expect(replaceMock).toHaveBeenLastCalledWith(linPath('v49'), MODAL_NAVIGATION_OPTIONS);

    replaceMock.mockClear();
    window.history.replaceState({}, '', '/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    rendered.rerender(renderShellElement({
      character: {
        ...lin,
        rawText: '相关人物：阵天宗宗主',
      },
      navigationCharacters: [lin, qiao],
      version: 'v49',
      characterSequenceVersion: 'v51',
    }));

    const linkedButton = getCharacterMarkdownLink('阵天宗宗主');
    expect(linkedButton).toHaveAttribute('href', qiaoPath('v49'));
    fireEvent.click(linkedButton);

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith(qiaoPath('v49'), MODAL_NAVIGATION_OPTIONS);
    });
    expect(replaceMock).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(VERSION_STORAGE_KEY)).toBe(encodeVersionPreference('v51'));
  });

  it('disables modal version options when the current character does not exist in that version', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v50/characters/%E7%92%83%E5%AE%AB%E8%8A%B1%E7%81%AB');
    renderShell({
      character: huo,
      navigationCharacters: [lin, huo],
      version: 'v50',
      initialVersion: 'v50',
      availableVersions: ['v50', 'v51'],
    });
    await waitForPreferenceHydration('v50');

    await user.click(screen.getByRole('combobox', { name: "Detail version" }));
    const missingVersionOption = await screen.findByRole('option', { name: '4.9' });

    await user.click(missingVersionOption);
    expect(replaceMock).not.toHaveBeenCalledWith('/v49/characters/%E7%92%83%E5%AE%AB%E8%8A%B1%E7%81%AB', MODAL_NAVIGATION_OPTIONS);
  });

  it('swipes left on mobile to replace the route with the next character without modal return depth', async () => {
    setViewportWidth(390);
    window.history.replaceState({}, '', linPath());
    renderShell({ character: lin, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    const dialog = screen.getByRole('dialog', { name: '林若悠' });
    fireEvent.touchStart(dialog, { touches: [{ clientX: 320, clientY: 260 }] });
    fireEvent.touchMove(dialog, { touches: [{ clientX: 140, clientY: 266 }] });
    fireEvent.touchEnd(dialog);

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith(qiaoPath(), MODAL_NAVIGATION_OPTIONS);
    });
    expect(pushMock).not.toHaveBeenCalled();
    expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
  });

  it('lets a long mobile portrait swipe change only the active image', async () => {
    setViewportWidth(390);
    window.history.replaceState({}, '', linPath());
    renderShell({
      character: multiPortraitLin,
      navigationCharacters: [multiPortraitLin, qiao],
    });
    await waitForPreferenceHydration();

    const previewTrigger = screen.getByRole('button', { name: "Preview 林若悠 at full size" });
    fireEvent.touchStart(previewTrigger, { touches: [{ clientX: 320, clientY: 260 }] });
    fireEvent.touchMove(previewTrigger, { touches: [{ clientX: 100, clientY: 266 }] });
    fireEvent.touchEnd(previewTrigger, {
      changedTouches: [{ clientX: 100, clientY: 266 }],
    });

    expect(screen.getByRole('img', { name: '林若悠' }))
      .toHaveAttribute('src', linSecondPortrait.url);
    expect(replaceMock).not.toHaveBeenCalledWith(
      qiaoPath(),
      MODAL_NAVIGATION_OPTIONS,
    );
  });

  it('cancels a pending mobile swipe route replace when closing before the swipe transition ends', async () => {
    const restoreHistoryLength = mockHistoryLength(3);
    setViewportWidth(390);
    window.history.replaceState({}, '', linPath());
    renderShell({ character: lin, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    vi.useFakeTimers();
    try {
      const dialog = screen.getByRole('dialog', { name: '林若悠' });
      fireEvent.touchStart(dialog, { touches: [{ clientX: 320, clientY: 260 }] });
      fireEvent.touchMove(dialog, { touches: [{ clientX: 140, clientY: 266 }] });
      fireEvent.touchEnd(dialog);

      fireEvent.click(screen.getByRole('button', { name: "Close details" }));

      expect(backMock).toHaveBeenCalledTimes(1);
      expect(replaceMock).not.toHaveBeenCalledWith(qiaoPath(), MODAL_NAVIGATION_OPTIONS);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(240);
      });

      expect(replaceMock).not.toHaveBeenCalledWith(qiaoPath(), MODAL_NAVIGATION_OPTIONS);
    } finally {
      vi.useRealTimers();
      restoreHistoryLength();
    }
  });

  it('renders the swiped character in the same shell after the mobile swipe', async () => {
    setViewportWidth(390);
    window.history.replaceState({}, '', linPath());
    const view = renderShell({ character: lin, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    vi.useFakeTimers();
    try {
      const dialog = screen.getByRole('dialog', { name: '林若悠' });
      fireEvent.touchStart(dialog, { touches: [{ clientX: 320, clientY: 260 }] });
      fireEvent.touchMove(dialog, { touches: [{ clientX: 140, clientY: 266 }] });
      fireEvent.touchEnd(dialog);

      act(() => {
        vi.advanceTimersByTime(240);
      });

      expect(replaceMock).toHaveBeenCalledWith(qiaoPath(), MODAL_NAVIGATION_OPTIONS);

      await act(async () => {
        window.history.replaceState({}, '', qiaoPath());
        view.rerender(renderShellElement({ character: qiao, navigationCharacters: [lin, qiao] }));
        await Promise.resolve();
      });

      expect(screen.getByRole('dialog', { name: '乔梦玉' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('preserves linked modal navigation depth across a remount for the pending path', async () => {
    const user = userEvent.setup();
    const goSpy = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(4);
    window.history.replaceState({}, '', linPath());

    try {
      const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();

      await user.click(getCharacterMarkdownLink('乔梦玉'));
      expect(pushMock).toHaveBeenLastCalledWith(qiaoPath(), MODAL_NAVIGATION_OPTIONS);
      expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(readModalNavigationSessionPath()).toBe(qiaoPath());
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(qiaoPath());
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toEqual(expect.any(String));

      firstRender.unmount();
      window.history.replaceState({}, '', qiaoPath());
      renderShell({ character: qiao, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: "Return to the previous item" })).toBeInTheDocument();
        expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
        expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
        expect(readStoredScalar(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getByRole('button', { name: "Close details" }));

      expect(goSpy).toHaveBeenCalledWith(-2);
      expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY)).toBeNull();
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toBeNull();
      expect(backMock).not.toHaveBeenCalled();
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('preserves linked modal navigation depth when remounting on the hidden modal route', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', linPath());

    const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    await user.click(getCharacterMarkdownLink('乔梦玉'));
    expect(pushMock).toHaveBeenLastCalledWith(qiaoPath(), MODAL_NAVIGATION_OPTIONS);
    expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
    expect(readModalNavigationSessionPath()).toBe(qiaoPath());
    expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(qiaoPath());

    firstRender.unmount();
    window.history.replaceState({}, '', qiaoPath());
    renderShell({ character: qiao, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: "Return to the previous item" })).toBeInTheDocument();
      expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
    });
  });

  it('preserves accepted linked pending depth when StrictMode reruns the route modal effect', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', linPath());
    const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    await user.click(getCharacterMarkdownLink('乔梦玉'));
    expect(pushMock).toHaveBeenLastCalledWith(qiaoPath(), MODAL_NAVIGATION_OPTIONS);
    expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
    expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(qiaoPath());

    firstRender.unmount();
    window.history.replaceState({}, '', qiaoPath());
    render(
      <StrictMode>{renderShellElement({ character: qiao, characterSequenceVersion: 'v51' })}</StrictMode>,
    );
    await waitForPreferenceHydration();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: "Return to the previous item" })).toBeInTheDocument();
      expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toBeNull();
    });

    await user.click(screen.getByRole('button', { name: "Return to the previous item" }));

    expect(backMock).toHaveBeenCalledTimes(1);
    expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('0');
    expect(readModalNavigationSessionPath()).toBe(linPath());
    expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(linPath());
    expect(readStoredScalar(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toEqual(expect.any(String));
  });

  it('clears stale pending modal navigation state even when the current path matches', async () => {
    window.history.replaceState({}, '', qiaoPath());
    setModalNavigationSession(1, qiaoPath());
    setModalNavigationPending(qiaoPath(), 60_000);

    renderShell({ character: qiao, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: "Return to the previous item" })).not.toBeInTheDocument();
      expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY)).toBeNull();
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toBeNull();
    });
  });

  it('ignores close while a linked route push is pending from the first modal route', async () => {
    const user = userEvent.setup();
    const goSpy = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(4);
    window.history.replaceState({}, '', linPath());

    try {
      renderShell({ character: lin, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();

      await user.click(getCharacterMarkdownLink('乔梦玉'));
      expect(pushMock).toHaveBeenLastCalledWith(qiaoPath(), MODAL_NAVIGATION_OPTIONS);
      expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(qiaoPath());
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toEqual(expect.any(String));

      await user.click(screen.getByRole('button', { name: "Close details" }));

      expect(goSpy).not.toHaveBeenCalled();
      expect(backMock).not.toHaveBeenCalled();
      expect(replaceMock).not.toHaveBeenCalled();
      expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(readModalNavigationSessionPath()).toBe(qiaoPath());
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(qiaoPath());
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toEqual(expect.any(String));
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('ignores duplicate linked route pushes while a pending path is waiting to remount', async () => {
    window.history.replaceState({}, '', linPath());
    renderShell({ character: lin, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    const link = getCharacterMarkdownLink('乔梦玉');
    fireEvent.click(link);
    fireEvent.click(link);

    expect(pushMock).toHaveBeenCalledTimes(1);
    expect(pushMock).toHaveBeenCalledWith(qiaoPath(), MODAL_NAVIGATION_OPTIONS);
    expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
    expect(readModalNavigationSessionPath()).toBe(qiaoPath());
    expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(qiaoPath());
    expect(readStoredScalar(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toEqual(expect.any(String));
  });

  it('retries linked route pushes after a stale pending path blocks navigation', async () => {
    window.history.replaceState({}, '', linPath());
    renderShell({ character: lin, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();
    setModalNavigationSession(1, qiaoPath());
    setModalNavigationPending(qiaoPath(), 60_000);

    fireEvent.click(getCharacterMarkdownLink('乔梦玉'));

    expect(pushMock).toHaveBeenCalledTimes(1);
    expect(pushMock).toHaveBeenCalledWith(qiaoPath(), MODAL_NAVIGATION_OPTIONS);
    expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
    expect(readModalNavigationSessionPath()).toBe(qiaoPath());
    expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(qiaoPath());
    expect(Number(readStoredScalar(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY))).toBeGreaterThan(Date.now() - 10_000);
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

    const link = getCharacterMarkdownLink('阵天宗宗主');
    expect(link).toHaveAttribute('href', qiaoPath());
    await user.click(link);

    expect(pushMock).toHaveBeenCalledWith(qiaoPath(), MODAL_NAVIGATION_OPTIONS);
    expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
    expect(readModalNavigationSessionPath()).toBe(qiaoPath());
  });

  it('prefetches character markdown modal routes on intent and deduplicates repeated events', async () => {
    window.history.replaceState(
      {},
      '',
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?q=%E7%8E%89&gender=%E5%A5%B3&share=frag123xyz',
    );
    renderShell({
      character: {
        ...lin,
        rawText: '相关人物：阵天宗宗主',
      },
      navigationCharacters: [qiao],
      backgroundSearch: '?q=%E7%8E%89&gender=%E5%A5%B3&share=frag123xyz',
    });
    await waitForPreferenceHydration();

    const link = getCharacterMarkdownLink('阵天宗宗主');

    fireEvent.mouseEnter(link);
    fireEvent.focus(link);
    fireEvent.touchStart(link);

    expect(prefetchMock).toHaveBeenCalledTimes(1);
    expect(prefetchMock).toHaveBeenCalledWith(
      qiaoPath(),
      { kind: 'full', onInvalidate: expect.any(Function) },
    );
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('reuses one Embed RSC identity while preserving portrait display history', async () => {
    const currentCharacter = {
      ...han,
      rawText: '相关人物：乔梦玉',
    } satisfies CharacterRecord;
    const targetRouterPath = '/embed/v52/characters/%E4%B9%94%E6%A2%A6%E7%8E%89';
    const targetDisplayPath = `${targetRouterPath}?portrait=male`;
    window.history.replaceState(
      {},
      '',
      '/embed/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=male',
    );
    renderShell({
      character: currentCharacter,
      navigationCharacters: [currentCharacter, qiao],
      version: 'v52',
      initialVersion: 'v52',
      surface: 'embed',
    });
    await waitForPreferenceHydration('v52');

    const link = getCharacterMarkdownLink('乔梦玉');
    fireEvent.touchStart(link);
    fireEvent.click(link);

    expect(prefetchMock).toHaveBeenCalledWith(
      targetRouterPath,
      { kind: 'full', onInvalidate: expect.any(Function) },
    );
    expect(pushMock).toHaveBeenCalledWith(targetRouterPath, MODAL_NAVIGATION_OPTIONS);
    expect(readModalNavigationSessionPath()).toBe(targetDisplayPath);
    expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(targetDisplayPath);
  });

  it('prefetches lore markdown modal routes on intent and deduplicates repeated events', async () => {
    window.history.replaceState({}, '', linPath());
    renderShell({
      character: {
        ...lin,
        rawText: '相关设定：炼气期',
      },
      navigationCharacters: [lin],
      loreEntriesForLinks: [
        {
          id: 98,
          category: '境界体系',
          title: '炼气期',
          keys: ['炼气'],
        },
      ],
    });
    await waitForPreferenceHydration();

    const link = screen.getByRole('link', { name: '炼气期' });

    fireEvent.mouseEnter(link);
    fireEvent.focus(link);
    fireEvent.touchStart(link);

    expect(prefetchMock).toHaveBeenCalledTimes(1);
    expect(prefetchMock).toHaveBeenCalledWith(
      '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/98-%E7%82%BC%E6%B0%94%E6%9C%9F',
      { kind: 'full', onInvalidate: expect.any(Function) },
    );
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('ignores stale stored modal navigation depth from another modal path', async () => {
    const user = userEvent.setup();
    const goSpy = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(4);
    window.history.replaceState({}, '', linPath());
    setModalNavigationSession(2, qiaoPath());

    try {
      renderShell();
      await waitForPreferenceHydration();

      await waitFor(() => {
        expect(screen.queryByRole('button', { name: "Return to the previous item" })).not.toBeInTheDocument();
        expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getByRole('button', { name: "Close details" }));

      expect(goSpy).not.toHaveBeenCalled();
      expect(backMock).toHaveBeenCalledTimes(1);
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('ignores stale stored modal navigation depth from the same modal path', async () => {
    const user = userEvent.setup();
    const goSpy = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(4);
    window.history.replaceState({}, '', linPath());
    setModalNavigationSession(2, linPath());

    try {
      renderShell();
      await waitForPreferenceHydration();

      await waitFor(() => {
        expect(screen.queryByRole('button', { name: "Return to the previous item" })).not.toBeInTheDocument();
        expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY)).toBeNull();
        expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getByRole('button', { name: "Close details" }));

      expect(goSpy).not.toHaveBeenCalled();
      expect(backMock).toHaveBeenCalledTimes(1);
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('ignores stored modal navigation depth when the pending path does not match the current path', async () => {
    const user = userEvent.setup();
    const goSpy = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(4);
    window.history.replaceState({}, '', qiaoPath());
    setModalNavigationSession(2, qiaoPath());
    window.sessionStorage.setItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY, linPath());

    try {
      renderShell({ character: qiao, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();

      await waitFor(() => {
        expect(screen.queryByRole('button', { name: "Return to the previous item" })).not.toBeInTheDocument();
        expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY)).toBeNull();
        expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getByRole('button', { name: "Close details" }));

      expect(goSpy).not.toHaveBeenCalled();
      expect(backMock).toHaveBeenCalledTimes(1);
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('closes a live linked modal stack back to the gallery and clears navigation depth', async () => {
    const user = userEvent.setup();
    const goSpy = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(4);
    window.history.replaceState({}, '', linPath());

    try {
      const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();

      await user.click(getCharacterMarkdownLink('乔梦玉'));
      firstRender.unmount();
      window.history.replaceState({}, '', qiaoPath());
      renderShell({ character: qiao, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: "Return to the previous item" })).toBeInTheDocument();
        expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
        expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getByRole('button', { name: "Close details" }));

      expect(goSpy).toHaveBeenCalledWith(-2);
      expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
      expect(window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY)).toBeNull();
      expect(backMock).not.toHaveBeenCalled();
      expect(replaceMock).not.toHaveBeenCalled();
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('returns to the previous linked route modal layer without closing when live navigation depth is positive', async () => {
    const user = userEvent.setup();
    const goSpy = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    window.history.replaceState({}, '', linPath());

    try {
      const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();

      await user.click(getCharacterMarkdownLink('乔梦玉'));
      firstRender.unmount();
      window.history.replaceState({}, '', qiaoPath());
      renderShell({ character: qiao, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();
      await waitFor(() => {
        expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
        expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getByRole('button', { name: "Return to the previous item" }));

      expect(backMock).toHaveBeenCalledTimes(1);
      expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('0');
      expect(readModalNavigationSessionPath()).toBe(linPath());
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(linPath());
      expect(goSpy).not.toHaveBeenCalled();
      expect(replaceMock).not.toHaveBeenCalled();
    } finally {
      goSpy.mockRestore();
    }
  });

  it('disables character navigation when in linked modal history', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', linPath());
    const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao, huo] });
    await waitForPreferenceHydration();

    await user.click(getCharacterMarkdownLink('乔梦玉'));
    firstRender.unmount();
    window.history.replaceState({}, '', qiaoPath());
    const linkedRender = renderShell({ character: qiao, navigationCharacters: [lin, qiao, huo] });
    await waitForPreferenceHydration();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: "Return to the previous item" })).toBeInTheDocument();
      expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
    });

    expect(screen.getAllByRole('button', { name: "Next character" })[0]).toBeDisabled();
    expect(screen.getAllByRole('button', { name: "Previous character" })[0]).toBeDisabled();

    linkedRender.unmount();
  });

});

describe('CharacterModalShell backdrop dismissal', () => {
  beforeEach(() => {
    backMock.mockClear();
    replaceMock.mockClear();
    pushMock.mockClear();
    prefetchMock.mockClear();
    resetPrefetchedRoutes();
    document.documentElement.style.overflow = '';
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

  function getBackdrop() {
    const backdrop = document.querySelector('.l-modal-backdrop');
    expect(backdrop).not.toBeNull();
    return backdrop as Element;
  }

  it('closes when the press starts and ends on the backdrop itself', async () => {
    window.history.pushState({}, '', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    renderShell();
    await waitForPreferenceHydration();

    const backdrop = getBackdrop();
    fireEvent.pointerDown(backdrop);
    fireEvent.pointerUp(backdrop);
    expect(backMock).not.toHaveBeenCalled();
    fireEvent.click(backdrop);

    expect(backMock).toHaveBeenCalledTimes(1);
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('ignores a press that starts on the backdrop but ends inside the dialog', async () => {
    window.history.pushState({}, '', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    renderShell();
    await waitForPreferenceHydration();

    fireEvent.pointerDown(getBackdrop());
    const dialog = screen.getByRole('dialog', { name: '林若悠' });
    fireEvent.pointerUp(dialog);
    fireEvent.click(dialog);

    expect(backMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('ignores a press that starts inside the dialog and ends on the backdrop', async () => {
    window.history.pushState({}, '', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    renderShell();
    await waitForPreferenceHydration();

    fireEvent.pointerDown(screen.getByRole('dialog', { name: '林若悠' }));
    const backdrop = getBackdrop();
    fireEvent.pointerUp(backdrop);
    fireEvent.click(backdrop);

    expect(backMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });
});
