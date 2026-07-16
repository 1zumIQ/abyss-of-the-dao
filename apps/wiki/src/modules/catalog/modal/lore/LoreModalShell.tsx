'use client';

import { Button } from '@daoyuan/ui/button';
import { ArrowLeft, X } from 'lucide-react';
import { Badge } from '@daoyuan/ui/badge';
import { type ReactNode, useCallback, useEffect, useMemo, useRef } from 'react';
import { VERSION_LABELS, type VersionKey } from '@daoyuan/catalog/versioning';
import type { LoreRecord } from '@daoyuan/catalog/lore/domain';
import { loreEntryPath } from '@daoyuan/catalog/lore/routes';
import { buildCharacterTermLinks, buildLoreTermLinks, type CatalogTermLink, type CharacterTermLinkSource, type LoreTermLinkSource } from '@daoyuan/catalog/terms/domain';
import {
  deferModalCleanup,
  lockModalPageScrollWithReplayGuard,
  type DeferredModalCleanup,
} from '@/modules/catalog/modal/client';
import { MarkdownSection } from '@/modules/catalog/terms/ui';
import { EmbedWikiLink } from '../ui/EmbedWikiLink';
import { useModalRouteSession } from '@/modules/catalog/modal/client';
import { resolveModalSurface, type ModalSurfaceName } from '../ui/modal-surface';
import type { ModalSurfaceRouteAdapter } from '@/modules/catalog/modal/contracts';
import { shouldDeferModalEscapeToOverlay } from '@daoyuan/catalog/terms/popover';

const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

type LoreModalShellProps = {
  version: VersionKey;
  entry: LoreRecord;
  loreEntries: readonly LoreTermLinkSource[];
  characterLinks: readonly CharacterTermLinkSource[];
  surface: ModalSurfaceName;
  routeAdapter?: ModalSurfaceRouteAdapter;
};

function focusWithoutPageScroll(element: HTMLElement | null) {
  if (!element) return;

  try {
    element.focus({ preventScroll: true });
  } catch {
    element.focus();
  }
}

function isHiddenFromModalFocus(element: HTMLElement): boolean {
  return Boolean(element.closest('[aria-hidden="true"], [inert]'));
}

function LoreInfoGrid({ entry }: { entry: LoreRecord }) {
  return (
    <dl className="c-info-grid c-lore-info-grid c-lore-modal__info-grid">
      <div>
        <dt>词条 ID</dt>
        <dd>#{entry.id}</dd>
      </div>
      <div className="c-info-grid__alias">
        <dt>关键词</dt>
        <dd>{entry.keys.length ? entry.keys.join('、') : '未载'}</dd>
      </div>
    </dl>
  );
}

function LoreModalBackButton({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="c-icon-button c-character-modal__control-btn c-character-modal__back-btn"
      aria-label="返回上一项"
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

export function LoreModalShell({
  version,
  entry,
  loreEntries,
  characterLinks,
  surface,
  routeAdapter: routeAdapterOverride,
}: LoreModalShellProps) {
  const focusScopeRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const priorFocusRef = useRef<HTMLElement | null>(null);
  const cleanupRef = useRef<DeferredModalCleanup | null>(null);
  const canonicalPath = loreEntryPath(version, entry) as import('next').Route;
  const modalSurface = useMemo(() => resolveModalSurface(surface), [surface]);
  const { routeAdapter: surfaceRouteAdapter, policy: surfacePolicy } = modalSurface;
  const routeAdapter = routeAdapterOverride ?? surfaceRouteAdapter;
  const {
    modalNavigationDepth,
    isOpeningCancelled,
    clearShareLanding,
    prefetchLinkedModalRoute,
    pushLinkedModalRoute,
    closeModal,
    goBackToPreviousModalTarget,
  } = useModalRouteSession({
    version,
    canonicalPath,
    routeAdapter,
  });
  const loreLinks = useMemo(() => buildLoreTermLinks(version, loreEntries), [loreEntries, version]);
  const characterModalLinks = useMemo(
    () => buildCharacterTermLinks(version, characterLinks),
    [characterLinks, version],
  );

  const navigateToModalLink = useCallback((link: CatalogTermLink) => {
    if (link.href === canonicalPath) return;
    clearShareLanding();
    pushLinkedModalRoute(link.href);
  }, [canonicalPath, clearShareLanding, pushLinkedModalRoute]);

  const prefetchModalLink = useCallback((link: CatalogTermLink) => {
    if (link.href === canonicalPath) return;
    prefetchLinkedModalRoute(link.href);
  }, [canonicalPath, prefetchLinkedModalRoute]);

  useEffect(() => {
    if (isOpeningCancelled) return undefined;

    priorFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const restorePageScroll = lockModalPageScrollWithReplayGuard(cleanupRef);

    focusWithoutPageScroll(closeButtonRef.current);

    function focusableElements() {
      return Array.from(focusScopeRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? [])
        .filter((element) => (
          element.tabIndex >= 0
          && element !== dialogRef.current
          && !isHiddenFromModalFocus(element)
        ));
    }

    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') {
        if (shouldDeferModalEscapeToOverlay(event)) return;
        event.preventDefault();
        closeModal();
        return;
      }

      if (event.key !== 'Tab') return;

      const focusable = focusableElements();
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;

      const activeElement = document.activeElement;
      if (!focusScopeRef.current?.contains(activeElement)) {
        event.preventDefault();
        if (event.shiftKey) last.focus();
        else first.focus();
      } else if (event.shiftKey && activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      const priorFocus = priorFocusRef.current;
      deferModalCleanup(cleanupRef, restorePageScroll, () => focusWithoutPageScroll(priorFocus));
    };
  }, [closeModal, isOpeningCancelled]);

  if (isOpeningCancelled) return null;

  return (
    <div className="l-modal-backdrop" role="presentation" onMouseDown={closeModal}>
      <div ref={focusScopeRef} className="l-modal-wrapper" onMouseDown={(event) => event.stopPropagation()}>
        <section
          ref={dialogRef}
          className="c-character-modal c-character-modal--fg c-character-modal--route c-lore-modal is-idle"
          role="dialog"
          aria-modal="true"
          aria-label={entry.title}
          tabIndex={0}
        >
          <div className="c-character-modal__absolute-controls">
            {surfacePolicy.showWikiLink ? (
              <EmbedWikiLink href={canonicalPath} />
            ) : null}
            <Button
              ref={closeButtonRef}
              type="button"
              variant="ghost"
              size="icon"
              className="c-icon-button c-character-modal__control-btn c-character-modal__close-btn"
              aria-label="关闭详情"
              onClick={closeModal}
            >
              <X aria-hidden="true" className="size-5" />
            </Button>
          </div>
          {modalNavigationDepth > 0 ? (
            <LoreModalBackButton onClick={goBackToPreviousModalTarget}>
              <ArrowLeft aria-hidden="true" className="size-5" />
            </LoreModalBackButton>
          ) : null}

          <div className="c-character-modal__content c-lore-modal__content">
            <div className="c-character-modal__summary c-lore-modal__summary">
              <div className="c-character-modal__header">
                <div className="c-character-modal__title-stack">
                  <div className="c-character-modal__title-row c-lore-modal__title-row">
                    <h2 className="c-lore-modal__title">{entry.title}</h2>
                    <div className="c-character-detail__meta-badges c-lore-modal__badges" aria-label="词条属性">
                      <Badge variant="secondary">{VERSION_LABELS[version]}</Badge>
                      <Badge variant="outline">{entry.category}</Badge>
                    </div>
                  </div>
                </div>
              </div>
              <LoreInfoGrid entry={entry} />
            </div>

            <div className="c-lore-modal__separator" role="separator" aria-orientation="horizontal" />

            <MarkdownSection
              value={entry.rawText}
              characterNames={[]}
              excludeNames={[]}
              characterLinks={characterModalLinks}
              loreLinks={loreLinks}
              excludeLoreTerms={[entry.title, ...entry.keys]}
              onNavigateCharacterLink={navigateToModalLink}
              onNavigateLoreLink={navigateToModalLink}
              onIntentPrefetchCharacterLink={prefetchModalLink}
              onIntentPrefetchLoreLink={prefetchModalLink}
            />
          </div>
        </section>
      </div>
    </div>
  );
}
