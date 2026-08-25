'use client';

import { Button } from '@daoyuan/ui/button';
import { X } from 'lucide-react';
import { characterPath } from '@daoyuan/catalog/character/routes';
import type { VersionKey } from '@daoyuan/catalog/versioning';
import { useRouter } from 'next/navigation';

import {
  modalCharacterAssetCodec,
  modalLinksAssetCodec,
  type WikiCatalogAssetReference,
} from '@/modules/catalog/client-data/domain';
import {
  useWikiCatalogAssetData,
  useWikiCatalogAssetFailureDiagnostic,
} from '@/modules/catalog/client-data/client';
import {
  CharacterModalLoadingState,
} from '@/modules/catalog/modal/loading';
import {
  ModalBackdrop,
  useModalRouteSession,
} from '@/modules/catalog/modal/client';
import {
  CharacterModalShell,
  MissingCharacterModalShell,
} from './CharacterModalShell';
import {
  resolveModalSurface,
  type ModalSurfaceName,
} from '../ui/modal-surface';
import { ModalSearchHighlightProvider } from '@/modules/catalog/modal/ui/ModalSearchHighlightProvider';

type ModalCharacterRouteViewData =
  | {
    kind: 'missing-in-version';
    canonicalName: string;
    versionsWithCharacter: VersionKey[];
  }
  | {
    kind: 'found';
    canonicalName: string;
    characterAsset: WikiCatalogAssetReference;
    linksAsset: WikiCatalogAssetReference;
  };

function ModalCharacterAssetPendingState({
  error,
  name,
  onRetry,
  surface,
  version,
}: {
  error: boolean;
  name: string;
  onRetry: () => void;
  surface: ModalSurfaceName;
  version: VersionKey;
}) {
  const canonicalPath = characterPath(version, name) as import('next').Route;
  const { routeAdapter } = resolveModalSurface(surface);
  const {
    closeModal,
    isOpeningCancelled,
  } = useModalRouteSession({
    version,
    canonicalPath,
    routeAdapter,
    completeOpeningWhenMounted: error,
  });

  if (isOpeningCancelled) return null;
  if (!error) {
    return (
      <CharacterModalLoadingState
        label={name}
        onCancel={closeModal}
      />
    );
  }

  return (
    <ModalBackdrop onDismiss={closeModal}>
      <div className="l-modal-wrapper">
        <section
          className="c-character-modal c-character-modal--fg c-character-modal--route is-idle"
          role="dialog"
          aria-modal="true"
          aria-label={name}
        >
          <div className="c-character-modal__absolute-controls">
            <Button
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
          <div className="c-character-modal__content c-scroll-region">
            <div className="c-state-view c-state-view--error" role="alert">
              <h2>人物详情加载失败</h2>
              <p>静态人物数据暂时不可用，请重新加载。</p>
              <Button type="button" onClick={onRetry}>
                重新加载人物详情
              </Button>
            </div>
          </div>
        </section>
      </div>
    </ModalBackdrop>
  );
}

function FoundModalCharacterRouteView({
  data,
  surface,
  version,
}: {
  data: Extract<ModalCharacterRouteViewData, { kind: 'found' }>;
  surface: ModalSurfaceName;
  version: VersionKey;
}) {
  const router = useRouter();
  const characterResource = useWikiCatalogAssetData(
    data.characterAsset.pathname,
    modalCharacterAssetCodec,
    data.characterAsset.identity,
    true,
  );
  const linksResource = useWikiCatalogAssetData(
    data.linksAsset.pathname,
    modalLinksAssetCodec,
    data.linksAsset.identity,
    true,
  );
  useWikiCatalogAssetFailureDiagnostic({
    error: characterResource.error,
    pathname: data.characterAsset.pathname,
    resource: 'character',
    version,
  });
  useWikiCatalogAssetFailureDiagnostic({
    error: linksResource.error,
    pathname: data.linksAsset.pathname,
    resource: 'links',
    version,
  });
  const error = characterResource.error ?? linksResource.error;
  const hasMissingAsset = (
    characterResource.error?.kind === 'http'
    && characterResource.error.status === 404
  ) || (
    linksResource.error?.kind === 'http'
    && linksResource.error.status === 404
  );

  if (!characterResource.data || !linksResource.data) {
    return (
      <ModalCharacterAssetPendingState
        error={error !== undefined}
        name={data.canonicalName}
        onRetry={() => {
          if (hasMissingAsset) {
            router.refresh();
            return;
          }
          void Promise.all([
            characterResource.mutate(),
            linksResource.mutate(),
          ]);
        }}
        surface={surface}
        version={version}
      />
    );
  }

  return (
    <ModalSearchHighlightProvider>
      <CharacterModalShell
        character={characterResource.data.character}
        version={version}
        linkableCharacters={linksResource.data.charactersForNavigation}
        loreEntriesForLinks={linksResource.data.loreEntriesForLinks}
        availableVersions={characterResource.data.versionsWithCharacter}
        surface={surface}
      />
    </ModalSearchHighlightProvider>
  );
}

export function ModalCharacterRouteView({
  version,
  data,
  surface = 'default',
}: {
  version: VersionKey;
  data: ModalCharacterRouteViewData;
  surface?: ModalSurfaceName;
}) {
  if (data.kind === 'missing-in-version') {
    return (
      <ModalSearchHighlightProvider>
        <MissingCharacterModalShell
          name={data.canonicalName}
          version={version}
          availableVersions={data.versionsWithCharacter}
          surface={surface}
        />
      </ModalSearchHighlightProvider>
    );
  }

  return (
    <FoundModalCharacterRouteView
      data={data}
      surface={surface}
      version={version}
    />
  );
}
