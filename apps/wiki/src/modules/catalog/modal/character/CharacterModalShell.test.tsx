import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, type ComponentProps } from 'react';
import { renderToString } from 'react-dom/server';
import type { VersionKey } from '@daoyuan/catalog/versioning';
import type { CharacterRecord } from '@daoyuan/catalog/character/domain';
import {
  FAVORITES_STORAGE_KEY,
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
} from '@daoyuan/catalog/embed/protocol';
import { EMBED_MODAL_ROUTE_ADAPTER } from '@/modules/catalog/modal/embed/client';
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

vi.mock('next/navigation', () => ({
  useRouter: () => ({ back: backMock, replace: replaceMock, push: pushMock, prefetch: prefetchMock }),
  usePathname: vi.fn(() => window.location.pathname),
  useSearchParams: () => new URLSearchParams(window.location.search),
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

const huo = {
  ...lin,
  id: 3,
  name: '璃宫花火',
  aliases: [],
  rawText: '璃宫花火',
  image: '',
} satisfies CharacterRecord;

const han = {
  ...lin,
  id: 4,
  name: '韩立',
  aliases: [],
  affiliation: '散修',
  gender: '男',
  rawText: '韩立 散修',
  image: 'han-male.webp',
  imageThumb: 'han-male-thumb.webp',
  imageSize: { width: 800, height: 1200 },
  imageThumbSize: { width: 320, height: 480 },
  portraitVariants: {
    female: {
      image: 'han-female.webp',
      imageThumb: 'han-female-thumb.webp',
      imageSize: { width: 900, height: 1200 },
      imageThumbSize: { width: 360, height: 480 },
    },
  },
} satisfies CharacterRecord;

const hanWithoutFemaleThumb = {
  ...han,
  portraitVariants: {
    female: {
      image: 'han-female.webp',
      imageSize: { width: 900, height: 1200 },
    },
  },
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

function currentLinModalPath() {
  return '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0';
}

function currentQiaoPath() {
  return '/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89';
}

function currentQiaoModalPath() {
  return '/modal/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89';
}

function currentHuoModalPath() {
  return '/modal/v51/characters/%E7%92%83%E5%AE%AB%E8%8A%B1%E7%81%AB';
}

function currentHuoPath(version: VersionKey = 'v51') {
  return `/${version}/characters/%E7%92%83%E5%AE%AB%E8%8A%B1%E7%81%AB`;
}

function versionedQiaoPath(version: VersionKey) {
  return version === 'v51'
    ? currentQiaoPath()
    : `/${version}/characters/%E4%B9%94%E6%A2%A6%E7%8E%89`;
}

function versionedLinModalPath(version: VersionKey) {
  return version === 'v51'
    ? currentLinModalPath()
    : `/modal/${version}/characters/%E6%9E%97%E8%8B%A5%E6%82%A0`;
}

function versionedQiaoModalPath(version: VersionKey) {
  return version === 'v51'
    ? currentQiaoModalPath()
    : `/modal/${version}/characters/%E4%B9%94%E6%A2%A6%E7%8E%89`;
}

function getCharacterMarkdownLink(name: string): HTMLAnchorElement {
  const link = screen.getByRole('link', { name });
  expect(link).toHaveClass('c-character-link');
  return link as HTMLAnchorElement;
}

function getPreloadedImageHref(href: string): HTMLLinkElement | null {
  return document.head.querySelector<HTMLLinkElement>(`link[rel="preload"][as="image"][href="${href}"]`);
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

function mockCompletedImageSize(width: number, height: number): () => void {
  const completeDescriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'complete');
  const naturalWidthDescriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'naturalWidth');
  const naturalHeightDescriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'naturalHeight');

  Object.defineProperties(HTMLImageElement.prototype, {
    complete: {
      configurable: true,
      get: () => true,
    },
    naturalWidth: {
      configurable: true,
      get: () => width,
    },
    naturalHeight: {
      configurable: true,
      get: () => height,
    },
  });

  return () => {
    if (completeDescriptor) {
      Object.defineProperty(HTMLImageElement.prototype, 'complete', completeDescriptor);
    } else {
      Reflect.deleteProperty(HTMLImageElement.prototype, 'complete');
    }
    if (naturalWidthDescriptor) {
      Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', naturalWidthDescriptor);
    } else {
      Reflect.deleteProperty(HTMLImageElement.prototype, 'naturalWidth');
    }
    if (naturalHeightDescriptor) {
      Object.defineProperty(HTMLImageElement.prototype, 'naturalHeight', naturalHeightDescriptor);
    } else {
      Reflect.deleteProperty(HTMLImageElement.prototype, 'naturalHeight');
    }
  };
}

function mockCompletedImageDecode(width: number, height: number) {
  const completeDescriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'complete');
  const naturalWidthDescriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'naturalWidth');
  const naturalHeightDescriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'naturalHeight');
  const decodeDescriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'decode');
  let resolveDecode: (() => void) | undefined;
  const decodePromise = new Promise<void>((resolve) => {
    resolveDecode = resolve;
  });
  const decodeMock = vi.fn(() => decodePromise);

  Object.defineProperties(HTMLImageElement.prototype, {
    complete: {
      configurable: true,
      get: () => true,
    },
    naturalWidth: {
      configurable: true,
      get: () => width,
    },
    naturalHeight: {
      configurable: true,
      get: () => height,
    },
    decode: {
      configurable: true,
      value: decodeMock,
    },
  });

  return {
    decodeMock,
    resolveDecode: resolveDecode as () => void,
    restore: () => {
      if (completeDescriptor) {
        Object.defineProperty(HTMLImageElement.prototype, 'complete', completeDescriptor);
      } else {
        Reflect.deleteProperty(HTMLImageElement.prototype, 'complete');
      }
      if (naturalWidthDescriptor) {
        Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', naturalWidthDescriptor);
      } else {
        Reflect.deleteProperty(HTMLImageElement.prototype, 'naturalWidth');
      }
      if (naturalHeightDescriptor) {
        Object.defineProperty(HTMLImageElement.prototype, 'naturalHeight', naturalHeightDescriptor);
      } else {
        Reflect.deleteProperty(HTMLImageElement.prototype, 'naturalHeight');
      }
      if (decodeDescriptor) {
        Object.defineProperty(HTMLImageElement.prototype, 'decode', decodeDescriptor);
      } else {
        Reflect.deleteProperty(HTMLImageElement.prototype, 'decode');
      }
    },
  };
}

function mockSequentialImageDecode(width: number, height: number, resolvedDecodeCount: number) {
  const completeDescriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'complete');
  const naturalWidthDescriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'naturalWidth');
  const naturalHeightDescriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'naturalHeight');
  const decodeDescriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'decode');
  let callCount = 0;
  let resolvePendingDecode: (() => void) | undefined;
  const pendingDecode = new Promise<void>((resolve) => {
    resolvePendingDecode = resolve;
  });
  const decodeMock = vi.fn(() => {
    callCount += 1;
    return callCount <= resolvedDecodeCount ? Promise.resolve() : pendingDecode;
  });

  Object.defineProperties(HTMLImageElement.prototype, {
    complete: {
      configurable: true,
      get: () => true,
    },
    naturalWidth: {
      configurable: true,
      get: () => width,
    },
    naturalHeight: {
      configurable: true,
      get: () => height,
    },
    decode: {
      configurable: true,
      value: decodeMock,
    },
  });

  return {
    decodeMock,
    resolvePendingDecode: resolvePendingDecode as () => void,
    restore: () => {
      if (completeDescriptor) {
        Object.defineProperty(HTMLImageElement.prototype, 'complete', completeDescriptor);
      } else {
        Reflect.deleteProperty(HTMLImageElement.prototype, 'complete');
      }
      if (naturalWidthDescriptor) {
        Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', naturalWidthDescriptor);
      } else {
        Reflect.deleteProperty(HTMLImageElement.prototype, 'naturalWidth');
      }
      if (naturalHeightDescriptor) {
        Object.defineProperty(HTMLImageElement.prototype, 'naturalHeight', naturalHeightDescriptor);
      } else {
        Reflect.deleteProperty(HTMLImageElement.prototype, 'naturalHeight');
      }
      if (decodeDescriptor) {
        Object.defineProperty(HTMLImageElement.prototype, 'decode', decodeDescriptor);
      } else {
        Reflect.deleteProperty(HTMLImageElement.prototype, 'decode');
      }
    },
  };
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
  initialImageSize,
  surface = 'default',
  loreEntriesForLinks,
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
  initialImageSize?: { width: number; height: number };
  surface?: 'default' | 'embed';
  loreEntriesForLinks?: LoreTermLinkSource[];
} = {}) {
  const sequenceVersion = characterSequenceVersion ?? version;
  const characterSequenceEntries = navigationCharacters.map((item) => ({
    version: sequenceVersion,
    name: item.name,
    imageThumb: item.imageThumb,
  }));
  const resolveRoute = modalRouteScope === 'changelog'
    ? resolveChangelogModalRoute
    : (path: string) => resolveGalleryModalRoute(path, {
      backgroundSearch,
    });
  const shell = (
    <CharacterModalShell
      character={character}
      version={version}
      linkableCharacters={navigationCharacters}
      loreEntriesForLinks={loreEntriesForLinks}
      availableVersions={availableVersions}
      initialImageSize={initialImageSize}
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

function renderShellWithInitialImageSize(initialImageSize: { width: number; height: number }) {
  const ModalShellWithInitialImageSize = CharacterModalShell as React.ComponentType<
    ComponentProps<typeof CharacterModalShell> & {
      initialImageSize: { width: number; height: number };
    }
  >;

  return render(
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
          }}
        >
          <ModalShellWithInitialImageSize
            character={lin}
            version="v51"
            linkableCharacters={[lin, qiao]}
            initialImageSize={initialImageSize}
            surface="default"
          />
        </ModalInteractionProvider>
      </UserPreferencesProvider>
    </NuqsAdapter>,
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

describe('CharacterModalShell', () => {
  beforeEach(() => {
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
    await user.click(screen.getByRole('button', { name: '关闭详情' }));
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

      await user.click(screen.getByRole('button', { name: '关闭详情' }));

      expect(replaceMock).toHaveBeenCalledWith('/v51');
      expect(backMock).not.toHaveBeenCalled();
    } finally {
      restoreHistoryLength();
    }
  });

  it('does not read persisted modal navigation depth into the initial render output', () => {
    window.history.replaceState({}, '', currentLinPath());
    setModalNavigationSession(1, currentLinPath());
    const getItemSpy = vi.spyOn(window.sessionStorage.__proto__, 'getItem');

    try {
      const markup = renderToString(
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
              }}
            >
              <CharacterModalShell
                character={lin}
                version="v51"
                linkableCharacters={[lin, qiao]}
                surface="default"
              />
            </ModalInteractionProvider>
          </UserPreferencesProvider>
        </NuqsAdapter>,
      );

      expect(markup).not.toContain('返回上一项');
      expect(getItemSpy).not.toHaveBeenCalledWith(MODAL_NAVIGATION_DEPTH_STORAGE_KEY);
    } finally {
      getItemSpy.mockRestore();
    }
  });

  it('renders route modal actions outside the content flex layout and anchors applause to the portrait', async () => {
    renderShell();
    await waitForPreferenceHydration();

    const dialog = screen.getByRole('dialog', { name: '林若悠' });
    const controls = dialog.querySelector('.c-character-modal__absolute-controls');
    if (!(controls instanceof HTMLElement)) {
      throw new Error('Expected route modal absolute controls');
    }
    const favoriteButton = within(controls).getByRole('button', { name: '收藏 林若悠' });
    expect(favoriteButton).toHaveClass('c-character-action-button', 'c-character-modal__control-btn');
    expect(within(controls).queryByRole('button', { name: '为 林若悠 点赞' })).not.toBeInTheDocument();
    expect(within(controls).queryByRole('button', { name: /查看 林若悠 的热度统计/ })).not.toBeInTheDocument();
    expect(controls).toContainElement(screen.getByRole('button', { name: '分享' }));
    expect(controls).toContainElement(favoriteButton);
    expect(controls).toContainElement(screen.getByRole('button', { name: '关闭详情' }));
    const media = dialog.querySelector('.c-character-modal__media');
    const applausePill = media?.querySelector('.c-character-applause-pill--modal');
    expect(applausePill).toHaveClass('c-character-card__applause-pill', 'c-character-applause-pill--modal');
    expect(applausePill).toContainElement(screen.getByRole('button', { name: '为 林若悠 点赞' }));
    expect(dialog.querySelector('.c-character-detail-content__actions')).not.toBeInTheDocument();
  });

  it('keeps route modal utility controls available on mobile while moving applause to the portrait', async () => {
    setViewportWidth(390);
    renderShell();
    await waitForPreferenceHydration();

    const menu = document.querySelector<HTMLElement>('.c-character-modal__mobile-action-menu');
    if (!menu) throw new Error('Expected mobile action menu');
    fireEvent.click(within(menu).getByRole('button', { name: '更多操作' }));
    expect(screen.getByRole('button', { name: '分享' })).not.toHaveClass('c-desktop-only');
    expect(screen.getByRole('button', { name: '收藏 林若悠' })).not.toHaveClass('c-desktop-only');
    expect(within(menu).queryByRole('button', { name: '为 林若悠 点赞' })).not.toBeInTheDocument();
    expect(document.querySelector('.c-character-modal__media')).toContainElement(
      screen.getByRole('button', { name: '为 林若悠 点赞' }),
    );
  });

  it('keeps the normal mobile utility action row separate from the portrait applause pill', async () => {
    setViewportWidth(390);
    renderShell();
    await waitForPreferenceHydration();

    const menu = document.querySelector<HTMLElement>('.c-character-modal__mobile-action-menu');
    if (!menu) throw new Error('Expected mobile action menu');
    const drawer = menu.querySelector<HTMLElement>('.c-action-drawer');
    expect(within(menu).queryByRole('button', { name: /为 林若悠 点赞/ })).not.toBeInTheDocument();
    expect(within(menu).queryByRole('button', { name: /查看 林若悠 的热度统计/ })).not.toBeInTheDocument();
    expect(drawer).toBeInTheDocument();
    expect(document.querySelector('.c-character-modal__media')).toContainElement(
      screen.getByRole('button', { name: /为 林若悠 点赞/ }),
    );
  });

  it('keeps the embed mobile utility action row separate from the portrait applause pill', async () => {
    setViewportWidth(390);
    renderShell({ surface: 'embed' });
    await waitForPreferenceHydration();

    const menu = document.querySelector<HTMLElement>('.c-character-modal__mobile-action-menu');
    if (!menu) throw new Error('Expected mobile action menu');
    const wiki = within(menu).getByRole('link', { name: '在道渊 WIKI 中打开' });
    const drawer = menu.querySelector<HTMLElement>('.c-action-drawer');
    expect(within(menu).queryByRole('button', { name: /为 林若悠 点赞/ })).not.toBeInTheDocument();
    expect(within(menu).queryByRole('button', { name: /查看 林若悠 的热度统计/ })).not.toBeInTheDocument();
    expect(wiki.nextElementSibling).toBe(drawer);
    expect(document.querySelector('.c-character-modal__media')).toContainElement(
      screen.getByRole('button', { name: /为 林若悠 点赞/ }),
    );
  });

  it('opens the route modal expanded with the mobile scroll cue available', async () => {
    setViewportWidth(390);
    renderShell();
    await waitForPreferenceHydration();

    const dialog = screen.getByRole('dialog', { name: '林若悠' });
    expect(dialog).toHaveClass('c-character-modal--route');
    expect(dialog).not.toHaveClass('is-collapsed');
    expect(screen.getByRole('button', { name: '展开详情' })).toBeInTheDocument();
  });

  it('hydrates completed route images into the mobile image aspect', async () => {
    setViewportWidth(390);
    const restoreImageSize = mockCompletedImageSize(1000, 1250);

    try {
      renderShell();
      await waitForPreferenceHydration();

      const dialog = screen.getByRole('dialog', { name: '林若悠' });
      await waitFor(() => {
        expect(dialog.style.getPropertyValue('--modal-image-aspect')).toBe('0.8');
      });
      expect(dialog.style.getPropertyValue('--modal-image-height-ratio')).toBe('1.25');
    } finally {
      restoreImageSize();
    }
  });

  it('keeps the thumbnail visible until the full modal image decodes', async () => {
    const imageDecode = mockCompletedImageDecode(1000, 1250);
    const characterWithThumb = {
      ...lin,
      imageThumb: 'fresh-lin.thumb.png',
    } satisfies CharacterRecord;

    try {
      renderShell({ character: characterWithThumb });
      await waitForPreferenceHydration();

      const largeImage = screen.getByRole('img', { name: '林若悠' });
      const thumbImage = document.querySelector<HTMLImageElement>('.c-character-modal__media-image--thumb');
      if (!thumbImage) throw new Error('Expected thumbnail image');

      await waitFor(() => {
        expect(imageDecode.decodeMock).toHaveBeenCalled();
      });
      expect(largeImage).not.toHaveClass('is-loaded');
      expect(thumbImage).not.toHaveClass('is-hidden');

      await act(async () => {
        imageDecode.resolveDecode();
        await Promise.resolve();
      });

      await waitFor(() => {
        expect(largeImage).toHaveClass('is-loaded');
      });
      expect(thumbImage).toHaveClass('is-hidden');
    } finally {
      imageDecode.restore();
    }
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

    expect(screen.getByRole('img', { name: '韩立' })).toHaveAttribute('src', 'han-female.webp');
    expect(document.querySelector('.c-character-modal__media-image--thumb')).toHaveAttribute('src', 'han-female-thumb.webp');

    await user.click(screen.getByRole('img', { name: '韩立' }));
    const preview = screen.getByRole('dialog', { name: '韩立 图片预览' });
    expect(within(preview).getByRole('img', { name: '韩立' })).toHaveAttribute('src', 'han-female.webp');

    await user.click(screen.getByRole('button', { name: '关闭预览' }));
    await user.click(screen.getByRole('switch', { name: '使用女版立绘' }));

    await waitFor(() => {
      expect(window.location.search).toBe('?portrait=male');
    });
    expect(screen.getByRole('img', { name: '韩立' })).toHaveAttribute('src', 'han-male.webp');
  });

  it('uses the active female portrait size for the initial modal frame', async () => {
    window.history.replaceState({}, '', '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female');

    renderShell({
      character: han,
      navigationCharacters: [han],
      version: 'v52',
      initialVersion: 'v52',
      initialImageSize: han.imageSize,
    });

    const dialog = screen.getByRole('dialog', { name: '韩立' });
    expect(dialog.style.getPropertyValue('--modal-media-aspect')).toBe('0.75');
    expect(dialog.style.getPropertyValue('--modal-image-aspect')).toBe('0.75');
    expect(dialog.style.getPropertyValue('--modal-image-height-ratio')).toBe('1.333');
    await waitForPreferenceHydration('v52');
  });

  it('preloads the current character female portrait thumbnail after opening the modal', async () => {
    renderShell({
      character: han,
      navigationCharacters: [han],
      version: 'v52',
      initialVersion: 'v52',
    });
    await waitForPreferenceHydration('v52');

    expect(getPreloadedImageHref('han-female-thumb.webp')).not.toBeNull();
    expect(getPreloadedImageHref('han-female.webp')).toBeNull();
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

    fireEvent.click(screen.getByRole('button', { name: '展开详情' }));
    await waitFor(() => {
      expect(dialog).toHaveClass('is-collapsed');
    });
    content.scrollTop = 28;

    await user.click(screen.getByRole('switch', { name: '使用女版立绘' }));

    expect(dialog).toHaveClass('is-collapsed');
    expect(dialog).not.toHaveClass('is-expanding');
    expect(content.scrollTop).toBe(28);
    expect(window.location.search).toBe('?portrait=female');
    expect(screen.getByRole('img', { name: '韩立' })).toHaveAttribute('src', 'han-female.webp');
    expect(dialog.style.getPropertyValue('--modal-image-aspect')).toBe('0.75');
    expect(dialog.style.getPropertyValue('--modal-image-height-ratio')).toBe('1.333');
  });

  it('keeps the current visible portrait as a fallback while the target portrait catches up', async () => {
    const user = userEvent.setup();
    const imageDecode = mockSequentialImageDecode(900, 1200, 1);

    try {
      renderShell({
        character: hanWithoutFemaleThumb,
        navigationCharacters: [hanWithoutFemaleThumb],
        version: 'v52',
        initialVersion: 'v52',
      });
      await waitForPreferenceHydration('v52');

      await waitFor(() => {
        expect(imageDecode.decodeMock).toHaveBeenCalled();
      });
      await waitFor(() => {
        expect(screen.getByRole('img', { name: '韩立' })).toHaveClass('is-loaded');
      });

      await user.click(screen.getByRole('switch', { name: '使用女版立绘' }));

      const fallback = document.querySelector<HTMLImageElement>('.c-character-modal__portrait-fallback-image');
      expect(fallback).toHaveAttribute('src', 'han-male.webp');
      expect(document.querySelector('.c-character-modal__media-image--thumb')).not.toBeInTheDocument();
      expect(screen.getByRole('img', { name: '韩立' })).toHaveAttribute('src', 'han-female.webp');
      expect(screen.getByRole('img', { name: '韩立' })).not.toHaveClass('is-loaded');
    } finally {
      imageDecode.restore();
    }
  });

  it('uses a server-provided image size for the initial route modal aspect', async () => {
    setViewportWidth(390);
    renderShellWithInitialImageSize({ width: 1049, height: 1500 });
    await waitForPreferenceHydration();

    const dialog = screen.getByRole('dialog', { name: '林若悠' });
    expect(dialog.style.getPropertyValue('--modal-image-aspect')).toBe('0.699');
    expect(dialog.style.getPropertyValue('--modal-image-height-ratio')).toBe('1.43');
  });

  it('opens the fullscreen preview when clicking the modal large image', async () => {
    const user = userEvent.setup();
    renderShell();
    await waitForPreferenceHydration();

    await user.click(screen.getByRole('img', { name: '林若悠' }));

    expect(screen.getByRole('dialog', { name: '林若悠 图片预览' })).toBeInTheDocument();
  });

  it('collapses the mobile route modal from the scroll cue', async () => {
    const user = userEvent.setup();
    setViewportWidth(390);
    renderShell();
    await waitForPreferenceHydration();

    await user.click(screen.getByRole('button', { name: '展开详情' }));

    expect(screen.getByRole('dialog', { name: '林若悠' })).toHaveClass('is-collapsed');
  });

  it('snaps the mobile modal to the compact details anchor without smooth scroll drift', async () => {
    setViewportWidth(390);
    renderShell();
    await waitForPreferenceHydration();

    const dialog = screen.getByRole('dialog', { name: '林若悠' });
    const content = dialog.querySelector<HTMLDivElement>('.c-character-modal__content');
    const summary = dialog.querySelector<HTMLDivElement>('.c-character-modal__summary');
    if (!content || !summary) throw new Error('Expected mobile modal content and summary');

    Object.defineProperty(summary, 'offsetHeight', { configurable: true, value: 20 });
    Object.defineProperty(content, 'clientHeight', { configurable: true, value: 4 });
    const scrollToMock = vi.fn(function scrollTo(this: HTMLDivElement, options: ScrollToOptions) {
      if (options.behavior !== 'smooth') {
        this.scrollTop = Number(options.top ?? 0);
      }
    });
    Object.defineProperty(content, 'scrollTo', { configurable: true, value: scrollToMock });

    fireEvent.touchStart(dialog, { touches: [{ clientX: 220, clientY: 260 }] });
    const touchMoveResult = fireEvent.touchMove(dialog, {
      cancelable: true,
      touches: [{ clientX: 220, clientY: 240 }],
    });

    expect(touchMoveResult).toBe(false);
    await waitFor(() => {
      expect(dialog).toHaveClass('is-collapsed');
    });
    expect(content.style.getPropertyValue('--modal-summary-anchor')).toBe('20px');
    expect(content.scrollTop).toBe(20);
    expect(scrollToMock).toHaveBeenCalledWith({ top: 20, behavior: 'auto' });
  });

  it('restores the mobile modal to the full image anchor without a stale scroll frame', async () => {
    setViewportWidth(390);
    renderShell();
    await waitForPreferenceHydration();

    const dialog = screen.getByRole('dialog', { name: '林若悠' });
    const content = dialog.querySelector<HTMLDivElement>('.c-character-modal__content');
    if (!content) throw new Error('Expected mobile modal content');

    const scrollToMock = vi.fn(function scrollTo(this: HTMLDivElement, options: ScrollToOptions) {
      if (options.behavior !== 'smooth') {
        this.scrollTop = Number(options.top ?? 0);
      }
    });
    Object.defineProperty(content, 'scrollTo', { configurable: true, value: scrollToMock });

    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole('button', { name: '展开详情' }));
      act(() => {
        vi.advanceTimersByTime(840);
      });

      expect(dialog).toHaveClass('is-collapsed');
      content.scrollTop = 1;
      fireEvent.touchStart(dialog, { touches: [{ clientX: 220, clientY: 220 }] });
      const touchMoveResult = fireEvent.touchMove(dialog, {
        cancelable: true,
        touches: [{ clientX: 220, clientY: 246 }],
      });

      expect(touchMoveResult).toBe(false);
      expect(dialog).not.toHaveClass('is-collapsed');
      expect(dialog).toHaveClass('is-expanding');
      expect(content.scrollTop).toBe(0);
      expect(scrollToMock).toHaveBeenLastCalledWith({ top: 0, behavior: 'auto' });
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
      fireEvent.click(screen.getByRole('button', { name: '展开详情' }));
      act(() => {
        vi.advanceTimersByTime(840);
      });

      const highlight = document.querySelector('.c-shared-fragment-highlight');
      if (!(highlight instanceof HTMLElement)) {
        throw new Error('Expected shared fragment highlight');
      }

      fireEvent.click(within(highlight).getByRole('button', { name: '查看分享评论' }));
      expect(document.body.querySelector('.c-shared-message-popover')).toHaveTextContent('这段很关键');

      content.scrollTop = 1;
      fireEvent.touchStart(dialog, { touches: [{ clientX: 220, clientY: 220 }] });
      fireEvent.touchMove(dialog, {
        cancelable: true,
        touches: [{ clientX: 220, clientY: 246 }],
      });

      expect(dialog).not.toHaveClass('is-collapsed');
      expect(document.body.querySelector('.c-shared-message-popover')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('restores the mobile modal when a fast long pull crosses the compact anchor', async () => {
    setViewportWidth(390);
    renderShell();
    await waitForPreferenceHydration();

    const dialog = screen.getByRole('dialog', { name: '林若悠' });
    const content = dialog.querySelector<HTMLDivElement>('.c-character-modal__content');
    if (!content) throw new Error('Expected mobile modal content');

    const scrollToMock = vi.fn(function scrollTo(this: HTMLDivElement, options: ScrollToOptions) {
      if (options.behavior !== 'smooth') {
        this.scrollTop = Number(options.top ?? 0);
      }
    });
    Object.defineProperty(content, 'scrollTo', { configurable: true, value: scrollToMock });

    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole('button', { name: '展开详情' }));
      act(() => {
        vi.advanceTimersByTime(840);
      });

      expect(dialog).toHaveClass('is-collapsed');
      content.scrollTop = 188;
      fireEvent.touchStart(dialog, { touches: [{ clientX: 220, clientY: 220 }] });
      const touchMoveResult = fireEvent.touchMove(dialog, {
        cancelable: true,
        touches: [{ clientX: 220, clientY: 520 }],
      });

      expect(touchMoveResult).toBe(false);
      expect(dialog).not.toHaveClass('is-collapsed');
      expect(dialog).toHaveClass('is-expanding');
      expect(content.scrollTop).toBe(0);
      expect(scrollToMock).toHaveBeenLastCalledWith({ top: 0, behavior: 'auto' });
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

  it('ignores Escape when defaultPrevented even without a connected popover capture handler', async () => {
    window.history.pushState({}, '', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    renderShell();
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
    expect(screen.getByRole('dialog', { name: '林若悠' })).toBeInTheDocument();
  });

  it('ignores Escape while a mount-owned dao-term-popover is present without capture handlers', async () => {
    window.history.pushState({}, '', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    renderShell();
    await waitForPreferenceHydration();

    // Mount-owned open attribute (not a bare orphan tag).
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
    expect(screen.getByRole('dialog', { name: '林若悠' })).toBeInTheDocument();

    openPopover.remove();
  });

  it('MissingCharacterModalShell ignores Escape when defaultPrevented', async () => {
    window.history.pushState({}, '', '/v49/characters/%E7%92%83%E5%AE%AB%E8%8A%B1%E7%81%AB');
    renderMissingShell();
    await waitForPreferenceHydration('v49');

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
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('MissingCharacterModalShell ignores Escape while a mount-owned term popover is open', async () => {
    window.history.pushState({}, '', '/v49/characters/%E7%92%83%E5%AE%AB%E8%8A%B1%E7%81%AB');
    renderMissingShell();
    await waitForPreferenceHydration('v49');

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
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    openPopover.remove();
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

  it('replaces previous and next route navigation through canonical clean character paths without modal return depth', async () => {
    const user = userEvent.setup();
    window.history.replaceState(
      {},
      '',
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?foo=bar&name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&shareExpired=1&share=frag123xyz&fragment=old&message=hello&rev=2',
    );
    const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);
    expect(replaceMock).toHaveBeenLastCalledWith(currentQiaoModalPath(), MODAL_NAVIGATION_OPTIONS);
    expect(pushMock).not.toHaveBeenCalled();
    expect(replaceMock.mock.calls.at(-1)?.[0]).not.toContain('share');
    expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
    expect(readModalNavigationSessionPath()).toBeNull();

    pushMock.mockClear();
    replaceMock.mockClear();
    firstRender.unmount();
    window.history.replaceState({}, '', `${currentQiaoPath()}?foo=bar`);
    renderShell({ character: qiao, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    await user.click(screen.getAllByRole('button', { name: '上一个角色' })[0]);
    expect(replaceMock).toHaveBeenLastCalledWith(currentLinModalPath(), MODAL_NAVIGATION_OPTIONS);
    expect(pushMock).not.toHaveBeenCalled();
    expect(replaceMock.mock.calls.at(-1)?.[0]).not.toContain('share');
    expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
    expect(readModalNavigationSessionPath()).toBeNull();
  });

  it('routes changelog-scoped previous and next navigation through the changelog modal path without modal query', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', currentLinPath());
    renderShell({ character: lin, navigationCharacters: [lin, qiao], modalRouteScope: 'changelog' });
    await waitForPreferenceHydration();

    await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);

    expect(replaceMock).toHaveBeenLastCalledWith('/changelog/(..)v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89', MODAL_NAVIGATION_OPTIONS);
    expect(replaceMock.mock.calls.at(-1)?.[0]).not.toContain('modalVersion');
  });

  it('prefetches the previous and next modal routes and preloads thumbnails without preloading full portraits', async () => {
    const huoPreview = { ...huo, image: 'huo-full.png', imageThumb: 'huo-thumb.png' } satisfies CharacterRecord;
    const qiaoPreview = { ...qiao, image: 'qiao-full.png', imageThumb: 'qiao-thumb.png' } satisfies CharacterRecord;

    renderShell({ character: lin, navigationCharacters: [huoPreview, lin, qiaoPreview] });
    await waitForPreferenceHydration();

    await waitFor(() => {
      expect(prefetchMock).toHaveBeenCalledWith(currentHuoModalPath(), { kind: 'full', onInvalidate: expect.any(Function) });
      expect(prefetchMock).toHaveBeenCalledWith(currentQiaoModalPath(), { kind: 'full', onInvalidate: expect.any(Function) });
    });
    expect(prefetchMock).not.toHaveBeenCalledWith(currentLinModalPath(), expect.anything());
    expect(getPreloadedImageHref('huo-thumb.png')).not.toBeNull();
    expect(getPreloadedImageHref('qiao-thumb.png')).not.toBeNull();
    expect(getPreloadedImageHref('huo-full.png')).toBeNull();
    expect(getPreloadedImageHref('qiao-full.png')).toBeNull();
  });

  it('does not enable sequential character navigation or adjacent prefetch in embed mode even with a sequence context', async () => {
    const huoPreview = { ...huo, image: 'huo-full.png', imageThumb: 'huo-thumb.png' } satisfies CharacterRecord;
    const qiaoPreview = { ...qiao, image: 'qiao-full.png', imageThumb: 'qiao-thumb.png' } satisfies CharacterRecord;

    renderShell({
      character: lin,
      navigationCharacters: [huoPreview, lin, qiaoPreview],
      surface: 'embed',
    });
    await waitForPreferenceHydration();

    expect(prefetchMock).not.toHaveBeenCalled();
    expect(getPreloadedImageHref('huo-thumb.png')).toBeNull();
    expect(getPreloadedImageHref('qiao-thumb.png')).toBeNull();
    expect(screen.queryByRole('button', { name: '上一个角色' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '下一个角色' })).not.toBeInTheDocument();
  });

  it('renders a WIKI hyperlink to the canonical character path in embed mode', async () => {
    renderShell({ character: lin, surface: 'embed' });
    await waitForPreferenceHydration();

    const wikiLinks = screen.getAllByRole('link', { name: '在道渊 WIKI 中打开' });
    expect(wikiLinks.length).toBeGreaterThanOrEqual(1);
    for (const link of wikiLinks) {
      expect(link).toHaveAttribute('href', currentLinPath());
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      expect(link).toHaveClass('c-icon-button');
      expect(link).toHaveClass('c-character-modal__control-btn');
      expect(link.querySelector('svg')).toHaveClass('lucide-external-link');
      expect(link.textContent).toBe('');
    }
  });

  it('does not render a WIKI hyperlink outside embed mode', async () => {
    renderShell({ character: lin });
    await waitForPreferenceHydration();

    expect(screen.queryByRole('link', { name: '在道渊 WIKI 中打开' })).toBeNull();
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

    for (const button of screen.getAllByRole('button', { name: '上一个角色' })) {
      expect(button).toBeDisabled();
    }
    for (const button of screen.getAllByRole('button', { name: '下一个角色' })) {
      expect(button).toBeDisabled();
    }
  });

  it('enables previous and next route navigation when the current character is missing from the navigation list, fallback to first/last respectively', async () => {
    const user = userEvent.setup();
    renderShell({ character: lin, navigationCharacters: [qiao, { ...qiao, id: 3, name: '苏媚', aliases: [] }] });
    await waitForPreferenceHydration();

    for (const button of screen.getAllByRole('button', { name: '上一个角色' })) {
      expect(button).not.toBeDisabled();
    }
    for (const button of screen.getAllByRole('button', { name: '下一个角色' })) {
      expect(button).not.toBeDisabled();
    }

    const nextButtons = screen.getAllByRole('button', { name: '下一个角色' });
    await user.click(nextButtons[0]);
    expect(replaceMock).toHaveBeenLastCalledWith(currentQiaoModalPath(), MODAL_NAVIGATION_OPTIONS);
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

    if (!lastDialogControl || !desktopPrevious || !desktopNext) {
      throw new Error('Expected focusable dialog and navigation controls');
    }

    expect(focusScopeElements).toContain(desktopPrevious);
    expect(focusScopeElements).toContain(desktopNext);
    expect(mobilePrevious).toBeNull();
    expect(mobileNext).toBeNull();

    lastDialogControl.focus();
    await user.tab();

    expect(desktopPrevious).toHaveFocus();
  });

  it('keeps desktop navigation controls hidden and does not render mobile overlay arrows on mobile', async () => {
    setViewportWidth(390);
    renderShell();
    await waitForPreferenceHydration();

    const focusScopeElements = getModalFocusScopeElements();
    const desktopPrevious = document.querySelector<HTMLElement>('.c-modal-wrapper__desktop-nav-btn--prev');
    const desktopNext = document.querySelector<HTMLElement>('.c-modal-wrapper__desktop-nav-btn--next');
    const mobilePrevious = document.querySelector<HTMLElement>('.c-modal-wrapper__mobile-nav-overlay-btn--prev');
    const mobileNext = document.querySelector<HTMLElement>('.c-modal-wrapper__mobile-nav-overlay-btn--next');

    if (!desktopPrevious || !desktopNext) {
      throw new Error('Expected desktop navigation controls');
    }

    expect(mobilePrevious).toBeNull();
    expect(mobileNext).toBeNull();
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
        expect(document.documentElement.style.overflow).toBe('hidden');
        expect(document.body.style.overflow).toBe('hidden');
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
      expect(document.documentElement.style.overflow).toBe('hidden');
      expect(document.body.style.overflow).toBe('hidden');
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
      const focusScope = document.querySelector<HTMLElement>('.l-modal-wrapper');
      if (!focusScope) throw new Error('Expected modal focus scope');
      const focusable = getFocusableElements(focusScope).filter((element) => element !== dialog);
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

      expect(screen.getByRole('button', { name: '关闭详情' })).toHaveFocus();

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
    const missingPath = currentHuoPath('v49');
    window.history.replaceState({}, '', missingPath);
    setModalNavigationSessionWithStack(1, missingPath, [currentLinPath(), missingPath]);
    setModalNavigationPending(missingPath);

    try {
      renderMissingShell({ version: 'v49' });
      await waitForPreferenceHydration('v49');

      await waitFor(() => {
        expect(screen.getByRole('button', { name: '返回上一项' })).toBeInTheDocument();
        expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
        expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getByRole('button', { name: '返回上一项' }));

      expect(backMock).toHaveBeenCalledTimes(1);
      expect(goSpy).not.toHaveBeenCalled();
      expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('0');
      expect(readModalNavigationSessionPath()).toBe(currentLinPath());
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentLinPath());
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

    await user.click(screen.getByRole('button', { name: '关闭详情' }));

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
        expect(screen.getByRole('button', { name: '关闭详情' })).toHaveFocus();
      });
      await waitForPreferenceHydration('v49');

      expect(openerFocusSpy).not.toHaveBeenCalled();
      expect(document.documentElement.style.overflow).toBe('hidden');
      expect(document.body.style.overflow).toBe('hidden');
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
        expect(screen.getByRole('button', { name: '关闭详情' })).toHaveFocus();
      });
      await waitForPreferenceHydration();

      expect(openerFocusSpy).not.toHaveBeenCalled();
      expect(document.documentElement.style.overflow).toBe('hidden');
      expect(document.body.style.overflow).toBe('hidden');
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
      fireEvent.scroll(window);

      expect(scrollToSpy).toHaveBeenCalledWith({ top: 240, left: window.scrollX, behavior: 'auto' });
      expect(scrollY).toBe(240);
    } finally {
      scrollToSpy.mockRestore();
      if (originalScrollY) {
        Object.defineProperty(window, 'scrollY', originalScrollY);
      }
    }
  });

  it('restores page scroll after overlapping route modal locks unmount together', async () => {
    const rendered = render(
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
            }}
          >
            <CharacterModalShell
              character={lin}
              version="v51"
              linkableCharacters={[lin, qiao]}
              surface="default"
            />
            <CharacterModalShell
              character={qiao}
              version="v51"
              linkableCharacters={[lin, qiao]}
              surface="default"
            />
          </ModalInteractionProvider>
        </UserPreferencesProvider>
      </NuqsAdapter>,
    );
    await waitForPreferenceHydration();

    await waitFor(() => {
      expect(document.documentElement.style.overflow).toBe('hidden');
      expect(document.body.style.overflow).toBe('hidden');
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

    await user.click(screen.getByRole('combobox', { name: '详情版本' }));
    await user.click(await screen.findByRole('option', { name: '4.9' }));

    expect(replaceMock).toHaveBeenCalledWith(versionedLinModalPath('v49'), MODAL_NAVIGATION_OPTIONS);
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

  it('keeps gallery background filters on hidden version-change routes', async () => {
    const user = userEvent.setup();
    renderShell({
      backgroundSearch: '?q=%E6%9E%97&gender=%E5%A5%B3&share=x&fragment=y',
    });
    await waitForPreferenceHydration();

    await user.click(screen.getByRole('combobox', { name: '详情版本' }));
    await user.click(await screen.findByRole('option', { name: '4.9' }));

    expect(replaceMock).toHaveBeenCalledWith(
      `${versionedLinModalPath('v49')}?q=%E6%9E%97&gender=%E5%A5%B3`,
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
              resolveRoute: (path) => resolveGalleryModalRoute(path, {
              }),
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

    await user.click(screen.getByRole('combobox', { name: '详情版本' }));
    await user.click(await screen.findByRole('option', { name: '4.9' }));

    expect(replaceMock).toHaveBeenCalledWith(versionedLinModalPath('v49'), MODAL_NAVIGATION_OPTIONS);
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

    await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);

    expect(replaceMock).toHaveBeenCalledWith('/v51');
    expect(consumeShareModalPendingTarget()).toBe('/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89');
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('routes changelog-scoped version changes through the changelog modal path without modal query', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', currentLinPath());
    renderShell({
      character: lin,
      navigationCharacters: [lin, qiao],
      version: 'v51',
      availableVersions: ['v49', 'v51'],
      modalRouteScope: 'changelog',
    });
    await waitForPreferenceHydration();

    await user.click(screen.getByRole('combobox', { name: '详情版本' }));
    await user.click(await screen.findByRole('option', { name: '4.9' }));

    expect(replaceMock).toHaveBeenLastCalledWith('/changelog/(..)v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', MODAL_NAVIGATION_OPTIONS);
    expect(replaceMock.mock.calls.at(-1)?.[0]).not.toContain('modalVersion');
    expect(replaceMock.mock.calls.at(-1)?.[0]).not.toContain('modalSequenceVersion');
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('keeps previous and next navigation on the modal sequence version after a local version change', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', currentLinPath());
    const rendered = renderShell({ character: lin, navigationCharacters: [lin, qiao], version: 'v51' });
    await waitForPreferenceHydration();

    await user.click(screen.getByRole('combobox', { name: '详情版本' }));
    await user.click(await screen.findByRole('option', { name: '4.9' }));
    expect(replaceMock).toHaveBeenLastCalledWith(versionedLinModalPath('v49'), MODAL_NAVIGATION_OPTIONS);

    replaceMock.mockClear();
    rendered.unmount();
    window.history.replaceState({}, '', '/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    renderShell({ character: lin, navigationCharacters: [lin, qiao], version: 'v49', characterSequenceVersion: 'v51' });
    await waitForPreferenceHydration();

    await user.click(screen.getAllByRole('button', { name: '下一个角色' })[0]);

    expect(replaceMock).toHaveBeenCalledWith(currentQiaoModalPath(), MODAL_NAVIGATION_OPTIONS);
    expect(replaceMock.mock.calls.at(-1)?.[0]).not.toContain('modalVersion=v49');
    expect(replaceMock).not.toHaveBeenCalledWith(versionedQiaoModalPath('v49'), MODAL_NAVIGATION_OPTIONS);
    expect(pushMock).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(VERSION_STORAGE_KEY)).toBe(encodeVersionPreference('v51'));
  });

  it('lets linked character navigation inherit the current modal version after a local version change', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', `${currentLinPath()}?foo=bar`);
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

    await user.click(screen.getByRole('combobox', { name: '详情版本' }));
    await user.click(await screen.findByRole('option', { name: '4.9' }));
    expect(replaceMock).toHaveBeenLastCalledWith(versionedLinModalPath('v49'), MODAL_NAVIGATION_OPTIONS);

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
    expect(linkedButton).toHaveAttribute('href', versionedQiaoPath('v49'));
    fireEvent.click(linkedButton);

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith(versionedQiaoModalPath('v49'), MODAL_NAVIGATION_OPTIONS);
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

    await user.click(screen.getByRole('combobox', { name: '详情版本' }));
    const missingVersionOption = await screen.findByRole('option', { name: '4.9' });

    expect(missingVersionOption).toHaveAttribute('data-disabled');
    await user.click(missingVersionOption);
    expect(replaceMock).not.toHaveBeenCalledWith('/modal/v49/characters/%E7%92%83%E5%AE%AB%E8%8A%B1%E7%81%AB', MODAL_NAVIGATION_OPTIONS);
  });

  it('swipes left on mobile to replace the route with the next character without modal return depth', async () => {
    setViewportWidth(390);
    window.history.replaceState({}, '', currentLinPath());
    renderShell({ character: lin, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    const dialog = screen.getByRole('dialog', { name: '林若悠' });
    fireEvent.touchStart(dialog, { touches: [{ clientX: 320, clientY: 260 }] });
    fireEvent.touchMove(dialog, { touches: [{ clientX: 140, clientY: 266 }] });
    fireEvent.touchEnd(dialog);

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith(currentQiaoModalPath(), MODAL_NAVIGATION_OPTIONS);
    });
    expect(pushMock).not.toHaveBeenCalled();
    expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
  });

  it('cancels a pending mobile swipe route replace when closing before the swipe transition ends', async () => {
    const restoreHistoryLength = mockHistoryLength(3);
    setViewportWidth(390);
    window.history.replaceState({}, '', currentLinPath());
    renderShell({ character: lin, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    vi.useFakeTimers();
    try {
      const dialog = screen.getByRole('dialog', { name: '林若悠' });
      fireEvent.touchStart(dialog, { touches: [{ clientX: 320, clientY: 260 }] });
      fireEvent.touchMove(dialog, { touches: [{ clientX: 140, clientY: 266 }] });
      fireEvent.touchEnd(dialog);

      fireEvent.click(screen.getByRole('button', { name: '关闭详情' }));

      expect(backMock).toHaveBeenCalledTimes(1);
      expect(replaceMock).not.toHaveBeenCalledWith(currentQiaoModalPath(), MODAL_NAVIGATION_OPTIONS);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(240);
      });

      expect(replaceMock).not.toHaveBeenCalledWith(currentQiaoModalPath(), MODAL_NAVIGATION_OPTIONS);
    } finally {
      vi.useRealTimers();
      restoreHistoryLength();
    }
  });

  it('clears the mobile swipe transform when the route renders the swiped character in the same shell', async () => {
    setViewportWidth(390);
    window.history.replaceState({}, '', currentLinPath());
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

      expect(replaceMock).toHaveBeenCalledWith(currentQiaoModalPath(), MODAL_NAVIGATION_OPTIONS);

      await act(async () => {
        window.history.replaceState({}, '', currentQiaoPath());
        view.rerender(renderShellElement({ character: qiao, navigationCharacters: [lin, qiao] }));
        await Promise.resolve();
      });

      const swipedDialog = screen.getByRole('dialog', { name: '乔梦玉' });
      expect(swipedDialog.style.transform).toBe('');
      expect(swipedDialog.style.opacity).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('preserves linked modal navigation depth across a remount for the pending path', async () => {
    const user = userEvent.setup();
    const goSpy = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(4);
    window.history.replaceState({}, '', currentLinPath());

    try {
      const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();

      await user.click(getCharacterMarkdownLink('乔梦玉'));
      expect(pushMock).toHaveBeenLastCalledWith(currentQiaoModalPath(), MODAL_NAVIGATION_OPTIONS);
      expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(readModalNavigationSessionPath()).toBe(currentQiaoPath());
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentQiaoPath());
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toEqual(expect.any(String));

      firstRender.unmount();
      window.history.replaceState({}, '', currentQiaoPath());
      renderShell({ character: qiao, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: '返回上一项' })).toBeInTheDocument();
        expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
        expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
        expect(readStoredScalar(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getByRole('button', { name: '关闭详情' }));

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
    window.history.replaceState({}, '', currentLinPath());

    const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    await user.click(getCharacterMarkdownLink('乔梦玉'));
    expect(pushMock).toHaveBeenLastCalledWith(currentQiaoModalPath(), MODAL_NAVIGATION_OPTIONS);
    expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
    expect(readModalNavigationSessionPath()).toBe(currentQiaoPath());
    expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentQiaoPath());

    firstRender.unmount();
    window.history.replaceState({}, '', currentQiaoModalPath());
    renderShell({ character: qiao, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '返回上一项' })).toBeInTheDocument();
      expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
    });
  });

  it('preserves accepted linked pending depth when StrictMode reruns the route modal effect', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', currentLinPath());
    const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    await user.click(getCharacterMarkdownLink('乔梦玉'));
    expect(pushMock).toHaveBeenLastCalledWith(currentQiaoModalPath(), MODAL_NAVIGATION_OPTIONS);
    expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
    expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentQiaoPath());

    firstRender.unmount();
    window.history.replaceState({}, '', currentQiaoPath());
    render(
      <StrictMode>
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
              }}
            >
              <CharacterModalShell
                character={qiao}
                version="v51"
                linkableCharacters={[lin, qiao]}
                surface="default"
              />
            </ModalInteractionProvider>
          </UserPreferencesProvider>
        </NuqsAdapter>
      </StrictMode>,
    );
    await waitForPreferenceHydration();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '返回上一项' })).toBeInTheDocument();
      expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toBeNull();
    });

    await user.click(screen.getByRole('button', { name: '返回上一项' }));

    expect(backMock).toHaveBeenCalledTimes(1);
    expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('0');
    expect(readModalNavigationSessionPath()).toBe(currentLinPath());
    expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentLinPath());
    expect(readStoredScalar(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toEqual(expect.any(String));
  });

  it('clears stale pending modal navigation state even when the current path matches', async () => {
    window.history.replaceState({}, '', currentQiaoPath());
    setModalNavigationSession(1, currentQiaoPath());
    setModalNavigationPending(currentQiaoPath(), 60_000);

    renderShell({ character: qiao, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: '返回上一项' })).not.toBeInTheDocument();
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
    window.history.replaceState({}, '', currentLinPath());

    try {
      renderShell({ character: lin, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();

      await user.click(getCharacterMarkdownLink('乔梦玉'));
      expect(pushMock).toHaveBeenLastCalledWith(currentQiaoModalPath(), MODAL_NAVIGATION_OPTIONS);
      expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentQiaoPath());
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toEqual(expect.any(String));

      await user.click(screen.getByRole('button', { name: '关闭详情' }));

      expect(goSpy).not.toHaveBeenCalled();
      expect(backMock).not.toHaveBeenCalled();
      expect(replaceMock).not.toHaveBeenCalled();
      expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
      expect(readModalNavigationSessionPath()).toBe(currentQiaoPath());
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentQiaoPath());
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toEqual(expect.any(String));
    } finally {
      goSpy.mockRestore();
      restoreHistoryLength();
    }
  });

  it('ignores duplicate linked route pushes while a pending path is waiting to remount', async () => {
    window.history.replaceState({}, '', currentLinPath());
    renderShell({ character: lin, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();

    const link = getCharacterMarkdownLink('乔梦玉');
    fireEvent.click(link);
    fireEvent.click(link);

    expect(pushMock).toHaveBeenCalledTimes(1);
    expect(pushMock).toHaveBeenCalledWith(currentQiaoModalPath(), MODAL_NAVIGATION_OPTIONS);
    expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
    expect(readModalNavigationSessionPath()).toBe(currentQiaoPath());
    expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentQiaoPath());
    expect(readStoredScalar(MODAL_NAVIGATION_PENDING_AT_STORAGE_KEY)).toEqual(expect.any(String));
  });

  it('retries linked route pushes after a stale pending path blocks navigation', async () => {
    window.history.replaceState({}, '', currentLinPath());
    renderShell({ character: lin, navigationCharacters: [lin, qiao] });
    await waitForPreferenceHydration();
    setModalNavigationSession(1, currentQiaoPath());
    setModalNavigationPending(currentQiaoPath(), 60_000);

    fireEvent.click(getCharacterMarkdownLink('乔梦玉'));

    expect(pushMock).toHaveBeenCalledTimes(1);
    expect(pushMock).toHaveBeenCalledWith(currentQiaoModalPath(), MODAL_NAVIGATION_OPTIONS);
    expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
    expect(readModalNavigationSessionPath()).toBe(currentQiaoPath());
    expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentQiaoPath());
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
    expect(link).toHaveAttribute('href', currentQiaoPath());
    await user.click(link);

    expect(pushMock).toHaveBeenCalledWith(currentQiaoModalPath(), MODAL_NAVIGATION_OPTIONS);
    expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
    expect(readModalNavigationSessionPath()).toBe(currentQiaoPath());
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
      `${currentQiaoModalPath()}?q=%E7%8E%89&gender=%E5%A5%B3`,
      { kind: 'full', onInvalidate: expect.any(Function) },
    );
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('prefetches lore markdown modal routes on intent and deduplicates repeated events', async () => {
    window.history.replaceState({}, '', currentLinPath());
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
      '/modal/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/98-%E7%82%BC%E6%B0%94%E6%9C%9F',
      { kind: 'full', onInvalidate: expect.any(Function) },
    );
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('ignores stale stored modal navigation depth from another modal path', async () => {
    const user = userEvent.setup();
    const goSpy = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(4);
    window.history.replaceState({}, '', currentLinPath());
    setModalNavigationSession(2, currentQiaoPath());

    try {
      renderShell();
      await waitForPreferenceHydration();

      await waitFor(() => {
        expect(screen.queryByRole('button', { name: '返回上一项' })).not.toBeInTheDocument();
        expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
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
    const goSpy = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(4);
    window.history.replaceState({}, '', currentLinPath());
    setModalNavigationSession(2, currentLinPath());

    try {
      renderShell();
      await waitForPreferenceHydration();

      await waitFor(() => {
        expect(screen.queryByRole('button', { name: '返回上一项' })).not.toBeInTheDocument();
        expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY)).toBeNull();
        expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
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
    const goSpy = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    const restoreHistoryLength = mockHistoryLength(4);
    window.history.replaceState({}, '', currentQiaoPath());
    setModalNavigationSession(2, currentQiaoPath());
    window.sessionStorage.setItem(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY, currentLinPath());

    try {
      renderShell({ character: qiao, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();

      await waitFor(() => {
        expect(screen.queryByRole('button', { name: '返回上一项' })).not.toBeInTheDocument();
        expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBeNull();
        expect(window.sessionStorage.getItem(MODAL_NAVIGATION_SESSION_STORAGE_KEY)).toBeNull();
        expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getByRole('button', { name: '关闭详情' }));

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
    window.history.replaceState({}, '', currentLinPath());

    try {
      const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();

      await user.click(getCharacterMarkdownLink('乔梦玉'));
      firstRender.unmount();
      window.history.replaceState({}, '', currentQiaoPath());
      renderShell({ character: qiao, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: '返回上一项' })).toBeInTheDocument();
        expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
        expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getByRole('button', { name: '关闭详情' }));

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
    window.history.replaceState({}, '', currentLinPath());

    try {
      const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();

      await user.click(getCharacterMarkdownLink('乔梦玉'));
      firstRender.unmount();
      window.history.replaceState({}, '', currentQiaoPath());
      renderShell({ character: qiao, navigationCharacters: [lin, qiao] });
      await waitForPreferenceHydration();
      await waitFor(() => {
        expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
        expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBeNull();
      });

      await user.click(screen.getByRole('button', { name: '返回上一项' }));

      expect(backMock).toHaveBeenCalledTimes(1);
      expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('0');
      expect(readModalNavigationSessionPath()).toBe(currentLinPath());
      expect(readStoredScalar(MODAL_NAVIGATION_PENDING_PATH_STORAGE_KEY)).toBe(currentLinPath());
      expect(goSpy).not.toHaveBeenCalled();
      expect(replaceMock).not.toHaveBeenCalled();
    } finally {
      goSpy.mockRestore();
    }
  });

  it('disables character navigation when in linked modal history', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', currentLinPath());
    const firstRender = renderShell({ character: lin, navigationCharacters: [lin, qiao, huo] });
    await waitForPreferenceHydration();

    await user.click(getCharacterMarkdownLink('乔梦玉'));
    firstRender.unmount();
    window.history.replaceState({}, '', currentQiaoPath());
    const linkedRender = renderShell({ character: qiao, navigationCharacters: [lin, qiao, huo] });
    await waitForPreferenceHydration();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '返回上一项' })).toBeInTheDocument();
      expect(readStoredScalar(MODAL_NAVIGATION_DEPTH_STORAGE_KEY)).toBe('1');
    });

    expect(screen.getAllByRole('button', { name: '下一个角色' })[0]).toBeDisabled();
    expect(screen.getAllByRole('button', { name: '上一个角色' })[0]).toBeDisabled();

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
