'use client';
import { messages } from "./messages";
import { useLocale } from '@daoyuan/i18n/react';
import { translate, type Locale } from '@daoyuan/i18n/core';

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useModalInteractionActions, type ModalInteractionPatch } from "./ModalInteractionProvider";
import { createExternalStore, useExternalStoreSelector, type ExternalStore } from "./external-store";
import {
  buildActiveModalRoutePathSet,
  currentModalAddress,
  isSameModalRoute,
  MODAL_ROUTE_NAVIGATION_OPTIONS,
  modalRoutePathSetHas,
} from '@/features/modal/navigation/route-path';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import type { ScopedModalRouteTarget } from '@/features/modal/navigation/route-types';
import { primeModalPageScrollLock } from '@daoyuan/modal/frame/page-scroll-lock';
import { afterNextPaint } from '@daoyuan/modal/frame/after-next-paint';
import type { DecodedImageHandoff, ImageSource } from '@daoyuan/ui/image';
import { decodedImageHandoffFrom } from '@/shared/character/portrait';
import type { InfoGridCharacter } from '@/shared/character/InfoGrid';
import { prefetchFullModalRoute } from "./prefetch";
import { clearModalCloseToPath } from './modal-history';

export type ModalOpeningImage = Readonly<{
  portrait: ImageSource;
  handoff?: DecodedImageHandoff;
}>;

type OpeningOrigin = {
  paths: ReadonlySet<string>;
  backgroundPath: Route;
};

type OpeningRouteModal = OpeningOrigin & {
  targetKind: WikiEntryKind;
  image?: ModalOpeningImage;
  facts?: InfoGridCharacter;
  targetName?: string;
};

export type RouteModalOpeningState = Pick<OpeningRouteModal, 'targetKind' | 'image' | 'facts' | 'targetName'> & {
  label: string;
  onCancel: () => void;
};

type OpenRouteModalInput = Pick<OpeningRouteModal, 'backgroundPath' | 'facts' | 'targetName'> & {
  targetRoute: ScopedModalRouteTarget;
  context: ModalInteractionPatch;
  targetKind?: WikiEntryKind;
  portrait: ImageSource | undefined;
  /** Read synchronously on click. Only the image URLs survive navigation. */
  trigger?: HTMLAnchorElement;
};

type RouteModalCoordinatorActions = {
  prefetchRouteModal: (targetRoute: ScopedModalRouteTarget) => void;
  openRouteModal: (input: OpenRouteModalInput) => void;
  cancelRouteModalOpen: () => boolean;
};

type CoordinatorSnapshot = Readonly<{
  opening: OpeningRouteModal | null;
  cancelled: (OpeningOrigin & { navigationIssued: boolean }) | null;
  // History entries have a mounted dialog but no known background.
  mounted: { backgroundPath: Route | null } | null;
}>;

type RouteModalCoordinatorContextValue = Readonly<{
  actions: RouteModalCoordinatorActions;
  store: ExternalStore<CoordinatorSnapshot>;
  mount: (target: ScopedModalRouteTarget) => (() => void) | undefined;
}>;

const EMPTY_SNAPSHOT: CoordinatorSnapshot = { opening: null, cancelled: null, mounted: null };
const RouteModalCoordinatorContext = createContext<RouteModalCoordinatorContextValue>({
  actions: {
    prefetchRouteModal: () => undefined,
    openRouteModal: () => undefined,
    cancelRouteModalOpen: () => false,
  },
  store: createExternalStore(EMPTY_SNAPSHOT),
  mount: () => undefined,
});

function routeMatches({ paths }: OpeningOrigin, { href, displayPath }: ScopedModalRouteTarget) {
  return modalRoutePathSetHas(paths, href) || modalRoutePathSetHas(paths, displayPath);
}

function routeModalOpeningLabel(kind: WikiEntryKind, locale: Locale, name?: string): string {
  if (name) return translate(messages, locale, kind === 'lore' ? 'openingEntry' : 'openingCharacterDetails', { name });
  return kind === 'lore' ? translate(messages, locale, 'openingLoreEntry') : translate(messages, locale, 'openingCharacterDetailsGeneric');
}

export function RouteModalCoordinatorStateProvider({
  children,
}: {
  children: ReactNode;
}) {
  const router = useRouter();
  const { patchModalInteractionState } = useModalInteractionActions();
  const [store] = useState(() => createExternalStore<CoordinatorSnapshot>(EMPTY_SNAPSHOT));
  const mountedCount = useRef(0);
  const cancelRemoval = useRef<(() => void) | undefined>(undefined);
  const cancelPendingRemoval = useCallback(() => {
    cancelRemoval.current?.();
    cancelRemoval.current = undefined;
  }, []);
  useEffect(() => cancelPendingRemoval, [cancelPendingRemoval]);

  const value = useMemo<RouteModalCoordinatorContextValue>(() => ({
    store,
    actions: {
      prefetchRouteModal: ({ href }) => prefetchFullModalRoute(router, href),
      openRouteModal(input) {
        const { targetRoute, backgroundPath, context, targetKind = 'character', portrait, trigger, facts, targetName } = input;
        const { href, displayPath } = targetRoute;
        const opening: OpeningRouteModal = {
          paths: buildActiveModalRoutePathSet(href, displayPath),
          backgroundPath,
          targetKind,
          targetName,
          facts,
          image: portrait ? { portrait, handoff: decodedImageHandoffFrom(portrait.url, trigger) } : undefined,
        };

        // Browser Back can leave the previous modal's close target in session storage.
        clearModalCloseToPath();
        patchModalInteractionState(context);
        primeModalPageScrollLock();
        cancelPendingRemoval();
        store.set({ opening, cancelled: null, mounted: mountedCount.current > 0 ? store.get().mounted : null });
        router.push(href, MODAL_ROUTE_NAVIGATION_OPTIONS);
      },
      cancelRouteModalOpen() {
        const { opening, mounted } = store.get();
        if (!opening) return false;
        const { paths, backgroundPath } = opening;
        const navigationIssued = !isSameModalRoute(currentModalAddress(), backgroundPath);
        store.set({ opening: null, mounted, cancelled: { paths, backgroundPath, navigationIssued } });
        if (navigationIssued) router.replace(backgroundPath, MODAL_ROUTE_NAVIGATION_OPTIONS);
        return true;
      },
    },
    mount(target) {
      const { opening, cancelled, mounted } = store.get();
      if (cancelled && routeMatches(cancelled, target)) {
        if (!cancelled.navigationIssued) {
          store.set({ opening, mounted, cancelled: { ...cancelled, navigationIssued: true } });
          router.replace(cancelled.backgroundPath, MODAL_ROUTE_NAVIGATION_OPTIONS);
        }
        return;
      }

      // Route identity selects the handoff. Presence belongs to instances,
      // including overlapping instances of the same route.
      cancelPendingRemoval();
      mountedCount.current += 1;
      if (opening && routeMatches(opening, target)) {
        store.set({ opening: null, cancelled: null, mounted: { backgroundPath: opening.backgroundPath } });
      } else if (!mounted || cancelled) {
        store.set({ opening, cancelled: null, mounted: mounted ?? { backgroundPath: null } });
      }

      return () => {
        mountedCount.current -= 1;
        if (mountedCount.current > 0) return;
        // A replacement can take over before the background becomes visible.
        cancelRemoval.current = afterNextPaint(() => {
          cancelRemoval.current = undefined;
          store.set((current) => ({ ...current, mounted: null }));
        });
      };
    },
  }), [cancelPendingRemoval, patchModalInteractionState, router, store]);

  return (
    <RouteModalCoordinatorContext.Provider value={value}>
      {children}
    </RouteModalCoordinatorContext.Provider>
  );
}

export function useRouteModalActions(): RouteModalCoordinatorActions {
  return useContext(RouteModalCoordinatorContext).actions;
}

const selectPresence = ({ opening, mounted }: CoordinatorSnapshot) => opening !== null || mounted !== null;
const selectBackground = ({ opening, mounted }: CoordinatorSnapshot) => (
  opening?.backgroundPath ?? mounted?.backgroundPath ?? null
);

export function useHasRouteModal(): boolean {
  return useExternalStoreSelector(useContext(RouteModalCoordinatorContext).store, selectPresence);
}

/** The URL can name the detail while the chrome still belongs to the page underneath. */
export function useRouteModalBackgroundPath(): Route | null {
  return useExternalStoreSelector(useContext(RouteModalCoordinatorContext).store, selectBackground);
}

/** A mounted dialog subscribes only to cancellation. Retiring its loader
 * must not render the dialog again during its first layout. */
export function useRouteModalHandoff(target: ScopedModalRouteTarget) {
  const { store, mount } = useContext(RouteModalCoordinatorContext);
  const [openingImage] = useState(() => {
    const { opening } = store.get();
    return opening && routeMatches(opening, target) ? opening.image : undefined;
  });
  const isOpeningCancelled = useExternalStoreSelector(store, ({ cancelled }) => (
    cancelled !== null && routeMatches(cancelled, target)
  ));
  const { href, displayPath } = target;
  useLayoutEffect(() => mount({ href, displayPath }), [mount, href, displayPath, isOpeningCancelled]);
  return { openingImage, isOpeningCancelled };
}

const selectVisibleOpening = (snapshot: CoordinatorSnapshot) => (
  snapshot.mounted ? null : snapshot.opening
);

/** Opening data survives the handoff to a mounted route, but its layout view does not. */
export function useRouteModalOpeningState(): RouteModalOpeningState | null {
  const { actions, store } = useContext(RouteModalCoordinatorContext);
  const opening = useExternalStoreSelector(store, selectVisibleOpening);
  const { locale } = useLocale();
  const { cancelRouteModalOpen } = actions;
  return useMemo<RouteModalOpeningState | null>(() => (
    opening
      ? {
        targetKind: opening.targetKind,
        label: routeModalOpeningLabel(opening.targetKind, locale, opening.targetName),
        image: opening.image,
        facts: opening.facts,
        targetName: opening.targetName,
        onCancel: cancelRouteModalOpen,
      }
      : null
  ), [cancelRouteModalOpen, opening, locale]);
}
