'use client';

import { Button } from '@daoyuan/ui/button';
import { ArrowLeft, X } from 'lucide-react';
import { Badge } from '@daoyuan/ui/badge';
import { type ReactNode, useCallback, useMemo, useRef } from 'react';
import { VERSION_LABELS, type VersionKey } from '@daoyuan/catalog/versioning';
import type { LoreRecord } from '@daoyuan/catalog/lore/domain';
import { loreEntryPath } from '@daoyuan/catalog/lore/routes';
import { buildCharacterTermLinks, buildLoreTermLinks, type CatalogTermLink, type CharacterTermLinkSource, type LoreTermLinkSource } from '@daoyuan/catalog/terms/domain';
import { ModalBackdrop, useModalFocusContainment, useModalRouteSession } from '@/modules/catalog/modal/client';
import { MarkdownSection } from '@/modules/catalog/terms/ui';
import { EmbedWikiLink } from '../ui/EmbedWikiLink';
import { resolveModalSurface, type ModalSurfaceName } from '../ui/modal-surface';
import type { ModalSurfaceRouteAdapter } from '@/modules/catalog/modal/contracts';
import { SearchHighlightedText } from '@/shared/ui/SearchHighlight';

type LoreModalShellProps = {
  version: VersionKey;
  entry: LoreRecord;
  loreEntries: readonly LoreTermLinkSource[];
  characterLinks: readonly CharacterTermLinkSource[];
  surface: ModalSurfaceName;
  routeAdapter?: ModalSurfaceRouteAdapter;
};

function LoreInfoGrid({ entry }: { entry: LoreRecord }) {
  return (
    <dl className="c-info-grid c-lore-info-grid c-lore-modal__info-grid">
      <div>
        <dt>词条编号</dt>
        <dd>#{entry.id}</dd>
      </div>
      <div className="c-info-grid__alias">
        <dt>关键词</dt>
        <dd>
          <SearchHighlightedText text={entry.keys.length ? entry.keys.join('、') : '暂无资料'} />
        </dd>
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

  useModalFocusContainment({
    scopeRef: focusScopeRef,
    dialogRef,
    initialFocusRef: closeButtonRef,
    enabled: !isOpeningCancelled,
    onEscape: closeModal,
  });

  if (isOpeningCancelled) return null;

  return (
    <ModalBackdrop onDismiss={closeModal}>
      <div ref={focusScopeRef} className="l-modal-wrapper">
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

          <div className="c-character-modal__content c-lore-modal__content c-scroll-region">
            <div className="c-character-modal__summary c-lore-modal__summary">
              <div className="c-character-modal__header">
                <div className="c-character-modal__title-stack">
                  <div className="c-character-modal__title-row c-lore-modal__title-row">
                    <h2 className="c-lore-modal__title">
                      <SearchHighlightedText text={entry.title} />
                    </h2>
                    <div className="c-character-detail__meta-badges c-lore-modal__badges" aria-label="词条属性">
                      <Badge variant="secondary">{VERSION_LABELS[version]}</Badge>
                      <Badge variant="outline">
                        <SearchHighlightedText text={entry.category} />
                      </Badge>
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
    </ModalBackdrop>
  );
}
