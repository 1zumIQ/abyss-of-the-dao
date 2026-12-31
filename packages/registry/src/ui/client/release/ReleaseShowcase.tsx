'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { localizedHref } from '@daoyuan/i18n/routing';
import { registryMessages } from '@daoyuan/registry/messages';

import * as Effect from 'effect/Effect';
import { useContext, useEffect, useId, useMemo, useState, type ComponentProps } from 'react';

import { workshopModalEntryEmbedPath } from '@daoyuan/content/workshop-identity';
import { useEmbedMode } from '@daoyuan/workshop-client/shell/use-embed-mode';
import { releaseBrowseCodec, type ConsumerReleaseContentV1, type ReleaseBrowseIdentity } from '@daoyuan/registry/domain/release-browse';
import { useScopedEffect, useTimerSlot } from '@daoyuan/effect-kit/react';
import { timerSleep } from '@daoyuan/effect-kit/timers';
import { WIKI_ENTRY_LOOKUP_TIMEOUT_MS } from '@daoyuan/domain/wiki-package-publication';
import { useWorkshopConsumerRegistry } from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';
import { workshopEntryWikiKind } from '@daoyuan/domain/entry-content/facts';
import { EmbedFrameHost, type EmbedUnavailableReason } from '@daoyuan/modal/embed/ui/frame-host';
import { ModalFrameEnvelope, useModalSurface } from '@daoyuan/modal/frame';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import type { ConsumerEntryEmbedResolver } from '@daoyuan/registry/action-slots';
import type { PublicThumbnailV1 } from '@daoyuan/registry/domain/contracts';
import { RefreshActionButton } from '@daoyuan/ui/refresh-action-button';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';

import { ConsumerRegistryActionsContext } from '../ConsumerRegistryActionsContext';
import { sameRelease } from '../release-browse';
import { releaseDialog } from '../release-dialog';

import { AssetsSection } from './AssetsSection';
import { releaseSectionFailure, useReleaseBrowseController } from './use-release-browse-controller';
import { OpeningPresetsSection } from './OpeningPresetsSection';
import { EntriesSection, type ConsumerReleaseEntryItem } from './EntriesSection';
import { ReadmeSection } from './ReadmeSection';
import { StylesSection } from './StylesSection';

const resolveNoEntryEmbed: ConsumerEntryEmbedResolver = () => null;
function useNoEntryWikiEmbed(): ConsumerEntryEmbedResolver {
  return resolveNoEntryEmbed;
}

/** An entry embed that never answered, so nothing inside its frame reported why. */
class EntryEmbedUnavailableError extends Error {
  readonly _tag = 'EntryEmbedUnavailableError' as const;

  constructor(readonly reason: EmbedUnavailableReason, options?: ErrorOptions) {
    super('Entry embed did not become ready', options);
    this.name = 'EntryEmbedUnavailableError';
  }
}

type SelectedEntry = Pick<ConsumerReleaseEntryItem, 'entryId' | 'label'> & Readonly<{
  kind: Parameters<ConsumerEntryEmbedResolver>[1];
  mode: 'warming' | 'open' | 'failed' | 'retry';
}>;

function PreviewProgress() {
  const t = useTranslations(registryMessages);
  return (
    <span className="c-pub-showcase__preview-loading" role="status" aria-label={t("loading_preview")}>
      <LoadingIcon />
    </span>
  );
}

function PreviewLoading({ onCancel }: Readonly<{ onCancel(): void }>) {
  useModalSurface(onCancel);
  return (
    <ModalFrameEnvelope onDismiss={onCancel}>
      <PreviewProgress />
    </ModalFrameEnvelope>
  );
}

function SectionFailure({ details, retry }: Readonly<{
  details?: ReturnType<typeof releaseSectionFailure>;
  retry(): void;
}>) {
  const t = useTranslations(registryMessages);
  return (
    <div role="alert">
      <p className="c-pub-note">
        {t("this_section_is_temporarily_unavailable_other_content_can_still_be_vie")}{' '}
        <RefreshActionButton label={t("try_again")} onClick={retry} size="icon-sm" variant="ghost" />
      </p>
      {details ? <FailureDetails {...details} line /> : null}
    </div>
  );
}

// The independent site never needs the authenticated Tavern preview shell.
const inlineDialog = releaseDialog('read_entry_preview', () => import('../WorkshopConsumerPreview'));
type InlineDialog = Effect.Success<typeof inlineDialog>['InlineEntryPreview'];

function InlinePreview(props: ComponentProps<InlineDialog>) {
  const [Dialog, setDialog] = useState<InlineDialog | ReturnType<typeof releaseSectionFailure> | null>(null);
  const { packageId } = props.entry;
  useScopedEffect(() => Dialog === null ? inlineDialog.pipe(Effect.match({
    onSuccess: ({ InlineEntryPreview }) => setDialog(() => InlineEntryPreview),
    onFailure: (error) => setDialog(releaseSectionFailure(error, packageId, 'read_entry_preview')),
  })) : undefined, [Dialog, packageId]);

  if (!Dialog) return <PreviewLoading onCancel={props.inline.onClose} />;
  if (typeof Dialog !== 'function') return <SectionFailure details={Dialog} retry={() => setDialog(null)} />;
  return <Dialog {...props} />;
}

/** Choose once per intent. A late lookup cannot replace a visible document. */
function EntryEmbed({ entry, workshop, wiki, onClose, onFailed }: Readonly<{
  entry: SelectedEntry;
  workshop: string;
  wiki: ReturnType<ConsumerEntryEmbedResolver>;
  onClose(): void;
  onFailed(): void;
}>) {
  const { locale } = useLocale();
  const [path, setPath] = useState(wiki);
  const warming = entry.mode === 'warming';
  useScopedEffect(() => {
    if (path !== undefined) return undefined;
    return (wiki === undefined
      ? timerSleep(WIKI_ENTRY_LOOKUP_TIMEOUT_MS).pipe(Effect.as(null))
      : Effect.succeed(wiki)
    ).pipe(Effect.map(setPath));
  }, [path, wiki]);

  if (path === undefined) return warming ? null : <PreviewLoading onCancel={onClose} />;
  const src = localizedHref(path ?? workshop, locale);
  return (
    <EmbedFrameHost
      key={src}
      src={src}
      warming={warming}
      title={entry.label}
      loading={<PreviewProgress />}
      onClose={onClose}
      onUnavailable={(reason) => {
        if (!warming && reason === 'ready-timeout') {
          reportWorkshopClientFailure(new EntryEmbedUnavailableError(reason), { subsystem: 'registry', operation: 'show_entry_embed' });
        }
        if (path !== null) setPath(null);
        else if (warming) onClose();
        else onFailed();
      }}
    />
  );
}

interface ReleaseShowcaseProps extends Omit<ReleaseBrowseIdentity, 'documentSha256'> {
  initialContent?: unknown;
  packageName?: string;
  /** The cover the page shows. */
  packageCover: PublicThumbnailV1 | null;
  presetOnly?: boolean;
  /** Section anchor prefix for hero content chips; generate one internally when omitted. */
  regionId?: string;
}

/**
 * Hydrate the exact first page in the document. A previously pinned Index may
 * select a different version, or know a different availability or digest.
 * Replacing the key closes every old dialog and read before showing its pages.
 */
export function ReleaseShowcase({ initialContent, ...props }: ReleaseShowcaseProps) {
  const { consumerRegistry, status } = useWorkshopConsumerRegistry();
  const { packageId, version, availability } = props;
  const initial = useMemo(() => {
    if (initialContent == null) return null;
    const result = releaseBrowseCodec.safeDecode(initialContent);
    if (!result.success) return null;
    const data = result.data.data;
    return data.packageId === packageId && data.version === version && data.availability === availability
      && data.view.kind === 'overview' ? { identity: data, overview: data.view.projection } : null;
  }, [initialContent, packageId, version, availability]);
  const identity = useMemo(() => {
    if (status === 'loading' || status === 'failed') return initial?.identity ?? null;
    const pinned = consumerRegistry.releaseIdentity(packageId, version);
    return pinned?.availability === availability ? pinned : null;
  }, [consumerRegistry, status, initial, packageId, version, availability]);
  return (
    <ReleaseSections
      key={`${packageId}@${version}:${availability}:${identity?.documentSha256 ?? ''}`}
      {...props}
      identity={identity}
      initial={initial && identity && sameRelease(initial.identity, identity) ? initial.overview : null}
    />
  );
}

function ReleaseSections({
  identity,
  initial,
  availability,
  packageCover,
  packageId,
  packageName = packageId,
  presetOnly = false,
  regionId: regionIdProp,
  version,
}: ReleaseShowcaseProps & Readonly<{
  identity: ReleaseBrowseIdentity | null;
  initial: ConsumerReleaseContentV1 | null;
}>) {
  const t = useTranslations(registryMessages);
  const generatedRegionId = `release-showcase-${useId().replaceAll(':', '')}`;
  const regionId = regionIdProp ?? generatedRegionId;
  const controller = useReleaseBrowseController(identity, initial);
  const independent = useEmbedMode() === 'independent';
  const { privatePreview, status } = useWorkshopConsumerRegistry();
  const warmup = useTimerSlot();
  // Outside the consumer layout no app supplies Wiki embeds.
  const useEntryWikiEmbed = useContext(ConsumerRegistryActionsContext)?.slots.useEntryWikiEmbed
    ?? useNoEntryWikiEmbed;
  const resolveEntryEmbed = useEntryWikiEmbed(packageId, version);
  const [selected, setSelected] = useState<SelectedEntry | null>(null);
  const entryId = selected?.entryId;
  const entry = useMemo(() => entryId ? { packageId, version, entryId } : null, [entryId, packageId, version]);
  const {
    assetSlots,
    loadFailure,
    expired,
    overview,
    pendingViews,
    readmeOffsets,
    readmePage,
    preview,
    failures,
    entryPage,
    stylePage,
  } = controller;

  const canRead = status === 'ready' && identity !== null;
  const entryTarget = (item: ConsumerReleaseEntryItem, mode: SelectedEntry['mode']): SelectedEntry | null => {
    if (item.operation !== 'add' || availability !== 'available') return null;
    const kind = workshopEntryWikiKind(item.kind);
    return kind ? { entryId: item.entryId, label: item.label, kind, mode } : null;
  };

  const clearSelection = () => {
    warmup.clear();
    setSelected(null);
  };

  // Only a public frame under a resting pointer can be warm. A click
  // promotes the same keyed host, even if the Wiki lookup is still pending.
  const onIntent = (item: ConsumerReleaseEntryItem | null) => {
    if (!item) {
      warmup.clear();
      setSelected((current) => current?.mode === 'warming' ? null : current);
      return;
    }
    if (selected || warmup.armed || !canRead) return;
    const target = entryTarget(item, 'warming');
    if (target) warmup.arm(150, () => setSelected(target));
  };
  useEffect(() => () => warmup.clear(), [warmup, entryPage?.offset, canRead]);

  const showEntry = (item: ConsumerReleaseEntryItem): void => {
    warmup.clear();
    const target = entryTarget(item, 'open');
    setSelected(target);
    if (target) controller.hidePreview();
    else controller.showEntryDetail(item.entryId);
  };

  const failure = (kind: keyof typeof failures) => {
    const failed = canRead && failures[kind];
    return failed ? (
      <SectionFailure details={failed.details} retry={() => {
        if (kind === 'entry-detail' || kind === 'style-detail') clearSelection();
        controller.retrySection(failed.view);
      }} />
    ) : null;
  };
  const entryFailure = failures['entry-detail']?.view;
  const presetFailed = entryFailure?.kind === 'entry-detail' && entryFailure.collection === 'opening-presets';
  const work = { packageId, name: packageName, version, cover: packageCover };
  const opening = pendingViews.has('entry-detail') || pendingViews.has('style-detail');

  return (
    <div className="c-pub-showcase">
      {!overview && !loadFailure && (status === 'loading' || canRead) ? (
        <div className="c-pub-showcase__loading" role="status" aria-label={t("loading_release_content")}>
          <span className="c-skeleton c-pub-showcase__loading-line" />
          <span className="c-skeleton c-pub-showcase__loading-line" />
          <span className="c-skeleton c-pub-showcase__loading-line c-pub-showcase__loading-line--short" />
        </div>
      ) : null}

      {loadFailure && !expired ? (
        <div role="alert">
          <p className="c-pub-note">
            {t("release_content_temporarily_unavailable")}{' '}
            <RefreshActionButton
              label={t("read_again")}
              onClick={controller.retry}
              size="icon-sm"
              variant="ghost"
            />
          </p>
          <FailureDetails {...loadFailure} line />
        </div>
      ) : null}

      {!overview && status === 'failed' ? (
        <p className="c-pub-note" role="status">{t("release_content_temporarily_unavailable")}</p>
      ) : null}

      {expired ? (
        <p className="c-pub-note" role="status">
          {t("the_directory_snapshot_expired_refresh_the_page_to_continue")}</p>
      ) : null}

      {overview ? (
        <>
          {failure('assets')}
          {assetSlots.length > 0 ? (
            <AssetsSection
              images={assetSlots}
              onEnsure={canRead ? controller.ensureAssetItems : undefined}
              regionId={regionId}
            />
          ) : null}

          {failure('readme')}
          {overview.readme.preview !== null ? (
            <ReadmeSection
              canRead={canRead}
              readme={overview.readme}
              regionId={regionId}
              page={readmePage}
              pending={pendingViews.has('readme')}
              visitedOffsetCount={readmeOffsets.length}
              onContinue={controller.showReadmeContinuation}
              onPrevious={controller.showPreviousReadme}
              onNext={controller.showNextReadme}
            />
          ) : null}

          {canRead && selected?.mode === 'failed' && (
            <SectionFailure retry={() => setSelected({ ...selected, mode: 'retry' })} />
          )}
          {failure('entries')}
          {!presetFailed && failure('entry-detail')}
          {entryPage && entryPage.totalCount > 0 ? (
            <EntriesSection
              page={entryPage}
              pendingDetail={!canRead || pendingViews.has('entry-detail')}
              pendingPage={!canRead || pendingViews.has('entries')}
              regionId={regionId}
              onDetailShow={showEntry}
              onIntent={independent && !privatePreview && availability === 'available' ? onIntent : undefined}
              onPage={(offset) => {
                clearSelection();
                controller.showEntryPage(offset);
              }}
            />
          ) : null}

          {failure('styles')}
          {failure('style-detail')}
          {stylePage && stylePage.totalCount > 0 ? (
            <StylesSection
              page={stylePage}
              pendingDetail={!canRead || pendingViews.has('style-detail')}
              pendingPage={!canRead || pendingViews.has('styles')}
              regionId={regionId}
              onDetailShow={(path) => { clearSelection(); controller.showStyleDetail(path); }}
              onPage={(offset) => { clearSelection(); controller.showStylePage(offset); }}
            />
          ) : null}
        </>
      ) : null}

      {presetFailed && failure('entry-detail')}
      {overview?.openingPresets.length ? (
        <OpeningPresetsSection
          presets={overview.openingPresets}
          packageName={packageName}
          presetOnly={presetOnly}
          pending={!canRead || pendingViews.has('entry-detail')}
          regionId={regionId}
          onDetailShow={(entryId) => { clearSelection(); controller.showEntryDetail(entryId, 'opening-presets'); }}
        />
      ) : null}

      {/* Mount preview dialogs at the showcase root. Transformed sections would become containing blocks for their fixed descendants. */}
      {opening ? <PreviewLoading onCancel={controller.hidePreview} /> : null}
      {preview?.({ work, onClose: controller.hidePreview })}

      {/* Expiry stops new reads. An entry already open keeps its own document, like the previews above. */}
      {identity && entry && selected && selected.mode !== 'failed' && (canRead || selected.mode !== 'warming') ? independent ? (
        <EntryEmbed
          key={entry.entryId}
          entry={selected}
          workshop={workshopModalEntryEmbedPath(packageId, version, entry.entryId)}
          wiki={selected.mode === 'retry' ? null : resolveEntryEmbed(entry.entryId, selected.kind)}
          onClose={clearSelection}
          onFailed={() => setSelected({ ...selected, mode: 'failed' })}
        />
      ) : (
        <InlinePreview
          key={entry.entryId}
          entry={entry}
          privatePreview={privatePreview}
          inline={{
            documentSha256: identity.documentSha256,
            work,
            onClose: clearSelection,
          }}
        />
      ) : null}
    </div>
  );
}
