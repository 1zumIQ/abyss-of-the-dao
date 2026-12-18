'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';

import { Folder, ImagePlus, Trash } from 'lucide-react';
import { Button } from '@daoyuan/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@daoyuan/ui/dropdown-menu';
import { FeedbackStatus } from '@daoyuan/ui/feedback';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@daoyuan/ui/tooltip';
import {
  useRef,
  useState,
  type ChangeEvent,
  type ComponentProps,
  type CSSProperties,
  type DragEvent,
} from 'react';

import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import type { WorkshopAuthoringAssetsReadModelV1 } from '@daoyuan/editor/authoring/domain';
import { useImageComponents } from '@daoyuan/ui/image/components';

import { ConfirmDialog } from '@daoyuan/workshop-client/shell/ConfirmDialog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import {
  deleteCover,
} from '../../api/assets';
import { draftAssetPreviewPath } from '../../api/asset-preview';
import { uploadAndAttachImage } from '../../api/image-upload';
import { presentAuthoringFailureNotice, presentDraftSaveMessage, type AuthoringFailureNotice } from '../../failures';
import { formatBytes, pickImageFile, WORKSHOP_IMAGE_ACCEPT } from '../assets/asset-files';
import { useDraftAssets } from '../use-draft-assets';

type FailureMessage = AuthoringFailureNotice<keyof typeof messages.en>;

interface PackageCoverControlProps {
  editable: boolean;
  initial: WorkshopAuthoringAssetsReadModelV1;
}

export type CoverAsset = WorkshopAuthoringAssetsReadModelV1['assets'][number];

export function findCover(assets: WorkshopAuthoringAssetsReadModelV1['assets']): CoverAsset | null {
  return assets.find((asset) => asset.path === WORKSHOP_DYMOD_COVER_ASSET_PATH) ?? null;
}

const IMAGE_FORMATS: Readonly<Record<CoverAsset['mimeType'], string>> = {
  'image/webp': 'WebP',
};

function fileName(path: string): string {
  return path.split('/').at(-1) ?? path;
}

/** The bytes of a Draft image, read through its private preview, as a file the cover upload accepts. */
function readDraftImage(asset: CoverAsset): Promise<File> {
  return runPromise(Effect.gen(function* () {
    const response = yield* awaitPort(fetch(draftAssetPreviewPath(asset.previewTarget), {
      credentials: 'same-origin',
      cache: 'no-store',
    }));
    if (!response.ok) {
      return yield* Effect.fail(new Error(`The Draft image preview returned ${response.status}.`));
    }
    const blob = yield* awaitPort(response.blob());
    return new File([blob], fileName(asset.path), { type: blob.type || asset.mimeType });
  }));
}

/**
 * The cover of a Draft. An editable Draft shares the Draft's image state; a
 * read-only one shows the cover it was given, which may be all it was given,
 * and never registers that as the Draft's images.
 */
export function PackageCoverControl({
  editable,
  initial,
}: PackageCoverControlProps) {
  return editable
    ? <EditablePackageCover initial={initial} />
    : <ReadOnlyPackageCover assets={initial.assets} />;
}

// A read-only cover offers no action.
const ignore = () => undefined;

function ReadOnlyPackageCover({ assets }: Readonly<{ assets: WorkshopAuthoringAssetsReadModelV1['assets'] }>) {
  return (
    <CoverPanel
      cover={findCover(assets)}
      images={[]}
      message={null}
      tone="success"
      disabled
      busyLabel={null}
      onFile={ignore}
      onChoose={ignore}
      onRemove={ignore}
    />
  );
}

function CoverPanel({
  cover,
  images,
  message,
  tone,
  disabled,
  busyLabel,
  onFile,
  onChoose,
  onRemove,
}: Readonly<{
  cover: CoverAsset | null;
  /** Draft images that can become the cover. */
  images: readonly CoverAsset[];
  message: ComponentProps<typeof FeedbackStatus>['message'];
  tone: 'success' | 'error';
  disabled: boolean;
  /** Upload progress while a cover upload runs. */
  busyLabel: string | null;
  onFile: (file: File) => void;
  onChoose: (image: CoverAsset) => void;
  onRemove: () => void;
}>) {
  const translateCopy = useTranslations(messages);
  const { ThumbnailImage } = useImageComponents();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [dragActive, setDragActive] = useState(false);
  const busy = busyLabel !== null;
  const blocked = disabled || busy;

  function openFilePicker() {
    if (!blocked) fileInputRef.current?.click();
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const picked = pickImageFile(event.currentTarget.files);
    event.currentTarget.value = '';
    if (picked && !blocked) onFile(picked);
  }

  function handleDragEnter(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    dragDepth.current += 1;
    if (!blocked) setDragActive(true);
  }

  function handleDragLeave() {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragActive(false);
  }

  function handleDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    dragDepth.current = 0;
    setDragActive(false);
    const picked = pickImageFile(event.dataTransfer.files);
    if (picked && !blocked) onFile(picked);
  }

  const chooseMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={blocked || images.length === 0}>
          <Folder aria-hidden="true" />
          {translateCopy("packagecovercontrol.chooseFromImages")}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="c-basic-menu">
        {images.map((image) => (
          <DropdownMenuItem key={image.assetId} onSelect={() => onChoose(image)}>
            <span className="c-basic-menu__grow">{image.label}</span>
            <small className="c-basic-menu__path">{image.path}</small>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <section className="c-panel c-basic-card" aria-labelledby="basic-cover-title">
      <div className="c-basic-card__head">
        <h4 id="basic-cover-title">{translateCopy("packagecovercontrol.workCover")}</h4>
        <HelpHint label={translateCopy("packagecovercontrol.workCover")} size="compact">
          {translateCopy("packagecovercontrol.coverHelp")}
        </HelpHint>
        <FeedbackStatus
          className="c-basic-card__aside"
          label={translateCopy("packagecovercontrol.workCoverActions")}
          message={message}
          tone={tone}
        />
      </div>
      <TooltipProvider delayDuration={250}>
        <div className="c-basic-cover">
          {cover ? (
            <>
              <div
                className="c-basic-cover__img"
                style={{ '--cover-ratio': (cover.width / cover.height).toFixed(4) } as CSSProperties}
              >
                <ThumbnailImage
                  source={{
                    url: draftAssetPreviewPath(cover.previewTarget),
                    width: cover.width,
                    height: cover.height,
                  }}
                  alt=""
                  fill
                  sizes="12rem"
                  unoptimized
                  fallback={<span>{translateCopy("packagecovercontrol.coverFailedToLoad")}</span>}
                />
              </div>
              <div className="c-basic-cover__info">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <b tabIndex={0}>{cover.label}</b>
                  </TooltipTrigger>
                  <TooltipContent side="top">{cover.label}</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <code tabIndex={0}>{cover.path}</code>
                  </TooltipTrigger>
                  <TooltipContent side="top">{cover.path}</TooltipContent>
                </Tooltip>
                <small>
                  {translateCopy("packagecovercontrol.coverDetails", {
                    width: String(cover.width),
                    height: String(cover.height),
                    size: formatBytes(cover.byteLength),
                    format: IMAGE_FORMATS[cover.mimeType],
                  })}
                </small>
                <div className="c-basic-cover__actions">
                  {chooseMenu}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={busyLabel ?? translateCopy("packagecovercontrol.uploadWorkCover")}
                    disabled={blocked}
                    onClick={openFilePicker}
                  >
                    <ImagePlus aria-hidden="true" />
                    {busyLabel ?? translateCopy("packagecovercontrol.upload")}
                  </Button>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="c-basic-danger"
                        aria-label={translateCopy("packagecovercontrol.removeCoverAction")}
                        disabled={blocked}
                        onClick={onRemove}
                      >
                        <Trash aria-hidden="true" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top">{translateCopy("packagecovercontrol.removeCoverAction")}</TooltipContent>
                  </Tooltip>
                </div>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                className={`c-dropzone c-basic-cover__drop${dragActive ? ' is-active' : ''}`}
                aria-label={translateCopy("packagecovercontrol.uploadWorkCover")}
                disabled={blocked}
                onClick={openFilePicker}
                onDragEnter={handleDragEnter}
                onDragOver={(event) => event.preventDefault()}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
              >
                <span className="c-dropzone__icon" aria-hidden="true"><ImagePlus /></span>
                <b>{busyLabel ?? translateCopy("packagecovercontrol.dropTitle")}</b>
                <small>{translateCopy("packagecovercontrol.dropHint")}</small>
              </button>
              <div className="c-basic-cover__info">{chooseMenu}</div>
            </>
          )}
          <input
            ref={fileInputRef}
            className="c-basic-cover__input"
            type="file"
            accept={WORKSHOP_IMAGE_ACCEPT}
            disabled={blocked}
            tabIndex={-1}
            aria-hidden="true"
            onChange={chooseFile}
          />
        </div>
      </TooltipProvider>
    </section>
  );
}

function EditablePackageCover({
  initial,
}: Readonly<{ initial: WorkshopAuthoringAssetsReadModelV1 }>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const controller = useDraftAssets(initial);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState<FailureMessage | null>(null);
  // A removal failure stays inside the still-open confirmation; it moves to the page status once the dialog closes.
  const [removeError, setRemoveError] = useState<FailureMessage | null>(null);
  const presentMessage = (failure: FailureMessage | null) => presentAuthoringFailureNotice(failure, messages, locale);
  const renderedMessage = presentMessage(message);
  const [messageTone, setMessageTone] = useState<'success' | 'error'>('success');
  const assets = controller.snapshot.value;
  const cover = findCover(assets);
  const images = assets.filter((asset) => asset.path !== WORKSHOP_DYMOD_COVER_ASSET_PATH);

  const saveMessage = presentDraftSaveMessage(controller.snapshot.message, locale);
  const committedRefreshFailed = message !== null && 'messageKey' in message && (
    message.messageKey === 'packagecovercontrol.coverUpdatedRefreshFailed'
    || message.messageKey === 'packagecovercontrol.coverRemovedRefreshFailed'
  );
  const statusMessage = committedRefreshFailed
    ? renderedMessage
    : saveMessage ?? renderedMessage;
  const busyLabel = progress === null
    ? null
    : progress < 100
      ? translateCopy("packagecovercontrol.uploading", { value1: String(Math.round(progress)) })
      : translateCopy("packagecovercontrol.processing");

  /** Uploads a cover read by `readFile`: replaces the current cover, or creates it at the reserved path. */
  function uploadCover(readFile: () => Promise<File>) {
    return runPromise(Effect.gen(function* () {
      if (progress !== null || removing) return;
      setProgress(0);
      setMessage(null);
      yield* Effect.gen(function* () {
        const file = yield* awaitPort(readFile());
        yield* awaitPort(controller.structural('attach_image', (expectedRevision) => runPromise(Effect.gen(function* () {
          const outcome = yield* awaitPort(uploadAndAttachImage({
            file,
            draftId: initial.draftId,
            expectedRevision,
            operation: cover
              ? { kind: 'replace', assetId: cover.assetId }
              : {
                  kind: 'create',
                  label: translateCopy("packagecovercontrol.packageCover"),
                  path: WORKSHOP_DYMOD_COVER_ASSET_PATH,
                },
            onProgress: setProgress,
          }));
          return { revision: outcome.attached.revision };
        }))));
        setMessageTone('success');
        setMessage({ messageKey: controller.readSnapshot().message
          ? 'packagecovercontrol.coverUpdatedRefreshFailed'
          : 'packagecovercontrol.coverUpdated' });
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          setMessageTone('error');
          setMessage({ error, fallbackKey: "packagecovercontrol.theCoverCouldNotBeUploaded" });
        })),
        Effect.ensuring(Effect.sync(() => {
          setProgress(null);
        })),
      );
    }));
  }

  function removeCurrentCover() {
    return runPromise(Effect.gen(function* () {
      if (!cover || removing) return;
      setRemoving(true);
      setMessage(null);
      setRemoveError(null);
      yield* Effect.gen(function* () {
        yield* awaitPort(controller.structural('delete_draft_cover', (expectedRevision) => runPromise(Effect.gen(function* () {
          const result = yield* awaitPort(deleteCover({
            draftId: initial.draftId,
            assetId: cover.assetId,
            expectedRevision,
          }));
          return { revision: result.revision };
        }))));
        setRemoveOpen(false);
        setMessageTone('success');
        setMessage({ messageKey: controller.readSnapshot().message
          ? 'packagecovercontrol.coverRemovedRefreshFailed'
          : 'packagecovercontrol.coverRemoved' });
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          setRemoveError({ error, fallbackKey: "packagecovercontrol.theCoverCouldNotBeRemoved" });
        })),
        Effect.ensuring(Effect.sync(() => {
          setRemoving(false);
        })),
      );
    }));
  }

  return (
    <>
      <CoverPanel
        cover={cover}
        images={images}
        message={statusMessage}
        tone={saveMessage || committedRefreshFailed ? 'error' : messageTone}
        disabled={removing}
        busyLabel={busyLabel}
        onFile={(file) => void uploadCover(() => Promise.resolve(file))}
        onChoose={(image) => void uploadCover(() => readDraftImage(image))}
        onRemove={() => setRemoveOpen(true)}
      />

      <ConfirmDialog
        open={removeOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && removeError) {
            setMessageTone('error');
            setMessage(removeError);
          }
          setRemoveError(null);
          setRemoveOpen(nextOpen);
        }}
        title={translateCopy("packagecovercontrol.removeWorkCover")}
        description={translateCopy("packagecovercontrol.removingTheCoverAlsoRemovesReferencesInCharacterPortraits")}
        confirmLabel={translateCopy("packagecovercontrol.removeCover")}
        destructive
        busy={removing}
        error={presentMessage(removeError)}
        onConfirm={() => void removeCurrentCover()}
      />
    </>
  );
}
