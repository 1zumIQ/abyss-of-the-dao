'use client';
import { messages } from "../messages";
import { useTranslations } from '@daoyuan/i18n/react';

import { ModalFrame } from '@daoyuan/modal/frame';
import { Button } from '@daoyuan/ui/button';
import { DiagnosticsDisclosure } from '@daoyuan/ui/diagnostics';
import { FailureUploadSwitch } from '@daoyuan/ui/diagnostics-upload';
import { StatePanel } from '@daoyuan/ui/state-panel';
import { CircleAlert } from 'lucide-react';
import { characterPath } from '@daoyuan/content/character/routes';
import type { VersionKey } from '@daoyuan/content/versioning';
import { useRouter } from 'next/navigation';
import { useMemo } from 'react';

import {
  modalCharacterAssetCodec,
  modalLinksAssetCodec,
  type ModalCharacterAssetRouteResolution,
} from '@/features/modal/assets/contracts';
import {
  formatWikiCatalogAssetFailure,
  useWikiCatalogAssetFailureDiagnostic,
  wikiCatalogAssetFailureHandle,
  type WikiCatalogAssetResource,
} from './asset-failure-diagnostic';
import { useWikiCatalogAssetData } from '@/shared/catalog/use-wiki-catalog-data';
import { type WikiCatalogDataError } from '@/shared/catalog/http';
import { CharacterModalLoadingState } from '@/features/modal/loading/ModalLoadingStates';
import { useRouteModalOpeningState } from '@/features/modal/navigation/RouteModalCoordinator';
import { useModalRouteSession } from '@/features/modal/navigation/useModalRouteSession';
import {
  CharacterModalShell,
  MissingCharacterModalShell,
} from "./CharacterModalShell";
import type { CharacterEntry } from './character-entry';
import { resolveModalSurface, type ModalSurfaceName } from '../modal-surface';
import { ModalSearchHighlightProvider } from '../ModalSearchHighlightProvider';

/** What the route resolved, without the version the view takes apart; Omit per member keeps the union. */
type WithoutVersion<Resolution> = Resolution extends unknown ? Omit<Resolution, 'version'> : never;
type ModalCharacterRouteViewData = WithoutVersion<ModalCharacterAssetRouteResolution>;

function AssetDiagnostics({ error, resource, version }: {
  error: WikiCatalogDataError;
  resource: WikiCatalogAssetResource;
  version: VersionKey;
}) {
  return (
    <DiagnosticsDisclosure report={formatWikiCatalogAssetFailure(error, resource, version)}>
      <FailureUploadSwitch upload={wikiCatalogAssetFailureHandle(error).upload} />
    </DiagnosticsDisclosure>
  );
}

/**
 * A 404 asset belongs to another deployment; a 410 asset pins published
 * revisions past retention. Either way the page holds stale references, so a
 * refresh resolves current ones.
 */
function isMissingAsset(error: WikiCatalogDataError | undefined): boolean {
  return error?.kind === 'http' && (error.status === 404 || error.status === 410);
}

/**
 * The reason a read failed, as far as its error establishes it. A 404 or a
 * version mismatch does not say which side is older, so the copy does not either.
 */
function failureDescriptionKey(error: WikiCatalogDataError) {
  if (error.kind === 'network') return 'characterDetailsFailedDescription';
  if (isMissingAsset(error)) return 'characterDetailsMissing';
  if (error.kind === 'identity') return 'characterDetailsMismatch';
  if (error.kind === 'decode') return 'characterDetailsUnreadable';
  return 'characterDetailsServerFailed';
}

function ModalCharacterAssetPendingState({
  failure,
  name,
  onRetry,
  surface,
  version,
}: {
  failure: WikiCatalogDataError | undefined;
  name: string;
  onRetry: () => void;
  surface: ModalSurfaceName;
  version: VersionKey;
}) {
  const t = useTranslations(messages);
  const error = failure !== undefined;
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
        name={name}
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
          tone="error"
          title={t('characterDetailsFailed')}
          description={t(failureDescriptionKey(failure))}
          action={<Button type="button" onClick={onRetry}>{t('reloadCharacterDetails')}</Button>}
          details={<AssetDiagnostics error={failure} resource="character" version={version} />}
        />
      </div>
    </ModalFrame>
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
  const t = useTranslations(messages);
  const opening = useRouteModalOpeningState('visible');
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
  const character = characterResource.data?.character;
  const entry = useMemo<CharacterEntry | undefined>(
    () => character && { kind: 'builtin', version, character },
    [character, version],
  );

  function retryFailedAssets() {
    if (isMissingAsset(characterResource.error) || isMissingAsset(linksResource.error)) {
      router.refresh();
      return;
    }
    for (const asset of [characterResource, linksResource]) {
      if (asset.error && !asset.data && !asset.isValidating) void asset.mutate();
    }
  }

  if (!entry || !characterResource.data) {
    // The layout already shows this portrait. Keep it mounted while the
    // route loads its character instead of starting the same images again.
    if (!characterResource.error && opening?.image) return null;
    return (
      <ModalCharacterAssetPendingState
        failure={characterResource.error}
        name={data.canonicalName}
        onRetry={retryFailedAssets}
        surface={surface}
        version={version}
      />
    );
  }

  return (
    <ModalSearchHighlightProvider>
      <CharacterModalShell
        entry={entry}
        linkableCharacters={linksResource.data?.charactersForNavigation}
        loreEntriesForLinks={linksResource.data?.loreEntriesForLinks}
        linksNotice={!linksResource.data && linksResource.error ? (
          <div role="alert">
            {t('characterLinksFailed')}{' '}
            <Button type="button" onClick={retryFailedAssets}>{t('reloadCharacterDetails')}</Button>
            <AssetDiagnostics error={linksResource.error} resource="links" version={version} />
          </div>
        ) : null}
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
          aliases={data.aliases}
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
