'use client';
import { messages } from '../messages';
import { useTranslations } from '@daoyuan/i18n/react';

import { ModalFrame } from '@daoyuan/catalog/modal/frame';
import { Button } from '@daoyuan/ui/button';
import { StatePanel } from '@daoyuan/ui/state-panel';
import { CircleAlert } from 'lucide-react';
import { characterPath } from '@daoyuan/catalog/character/routes';
import type { VersionKey } from '@daoyuan/catalog/versioning';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';

import {
  modalCharacterAssetCodec,
  modalLinksAssetCodec,
  type WikiCatalogAssetReference,
} from '@/modules/catalog/client-data/domain';
import {
  useWikiCatalogAssetData,
  type WikiCatalogDataError,
} from '@/modules/catalog/client-data/client';
import {
  CharacterModalLoadingState,
} from '@/modules/catalog/modal/loading';
import {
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
  const t = useTranslations(messages);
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
    syncDisplayPath: false,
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
    <ModalFrame
      ariaLabel={name}
      onRequestClose={closeModal}
      dialogClassName="c-character-modal c-character-modal--fg c-character-modal--route is-idle"
      controlsClassName="c-character-modal__absolute-controls"
      closeButtonClassName="c-icon-button c-character-modal__control-btn c-character-modal__close-btn"
    >
      <div className="c-character-modal__content c-scroll-region" role="alert">
        <StatePanel
          icon={<CircleAlert strokeWidth={1.5} />}
          title={t('characterDetailsFailed')}
          description={t('characterDetailsFailedDescription')}
          action={<Button type="button" onClick={onRetry}>{t('reloadCharacterDetails')}</Button>}
        />
      </div>
    </ModalFrame>
  );
}

/** Logs each distinct asset request failure once. */
function useAssetFailureLog(
  error: WikiCatalogDataError | undefined,
  pathname: string,
  resource: 'character' | 'links',
  version: VersionKey,
): void {
  const reportedErrorRef = useRef<WikiCatalogDataError | undefined>(undefined);

  useEffect(() => {
    if (error === undefined || reportedErrorRef.current === error) return;
    reportedErrorRef.current = error;

    console.error('[Wiki Catalog] asset request failed', {
      code: 'WIKI_CATALOG_ASSET_REQUEST_FAILED',
      resource,
      version,
      kind: error.kind,
      status: error.status,
      pathname,
    });
  }, [error, pathname, resource, version]);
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
  useAssetFailureLog(characterResource.error, data.characterAsset.pathname, 'character', version);
  useAssetFailureLog(linksResource.error, data.linksAsset.pathname, 'links', version);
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
