'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { Button } from '@daoyuan/ui/button';
import { FeedbackStatus } from '@daoyuan/ui/feedback';
import { useState, type ComponentProps, type ReactNode } from 'react';

import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import type { WorkshopAuthoringAssetsReadModelV1 } from '@daoyuan/editor/authoring/domain';
import { useImageComponents } from '@daoyuan/ui/image/components';
import { HelpHint } from '@daoyuan/ui/help-hint';

import { ConfirmDialog } from '@daoyuan/workshop-client/shell/ConfirmDialog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { ImageQuickUpload } from '../../components/image-quick-upload';
import {
  deleteCover,
} from '../../api/assets';
import { draftAssetPreviewPath } from '../../api/asset-preview';
import { uploadAndAttachImage } from '../../api/image-upload';
import { presentAuthoringFailureNotice, presentDraftSaveMessage, type AuthoringFailureNotice } from '../../failures';
import { useDraftAssets } from '../use-draft-assets';

type FailureMessage = AuthoringFailureNotice<keyof typeof messages.en>;

interface PackageCoverControlProps {
  editable: boolean;
  initial: WorkshopAuthoringAssetsReadModelV1;
}

const byteOptions = {
  style: 'unit',
  unit: 'kilobyte',
  unitDisplay: 'short',
  maximumFractionDigits: 1,
} as const;
const byteFormatters = {
  en: new Intl.NumberFormat('en-US', byteOptions),
  zh: new Intl.NumberFormat('zh-CN', byteOptions),
};

function formatBytes(byteLength: number, locale: import('@daoyuan/i18n/core').Locale): string {
  return byteFormatters[locale].format(byteLength / 1_024);
}

type CoverAsset = WorkshopAuthoringAssetsReadModelV1['assets'][number];

function findCover(assets: WorkshopAuthoringAssetsReadModelV1['assets']): CoverAsset | null {
  return assets.find((asset) => asset.path === WORKSHOP_DYMOD_COVER_ASSET_PATH) ?? null;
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
    : <ReadOnlyPackageCover cover={findCover(initial.assets)} />;
}

// A disabled upload control never starts an upload.
const ignoreUpload = () => runPromise(Effect.void);

function ReadOnlyPackageCover({ cover }: Readonly<{ cover: CoverAsset | null }>) {
  const translateCopy = useTranslations(messages);
  return (
    <CoverPanel cover={cover} message={null} tone="success">
      {cover ? (
        <Button type="button" variant="outline" size="sm" disabled>
          {translateCopy("packagecovercontrol.remove")}
        </Button>
      ) : null}
      <ImageQuickUpload
        ariaLabel={translateCopy("packagecovercontrol.uploadWorkCover")}
        pickerAriaLabel={translateCopy("packagecovercontrol.selectCoverImage")}
        dialogDescription={translateCopy("packagecovercontrol.shownOnDirectoryCardsCroppedTo169From")}
        disabled
        onUpload={ignoreUpload}
        presentation="dialog"
      />
    </CoverPanel>
  );
}

function CoverPanel({ cover, message, tone, children }: Readonly<{
  cover: CoverAsset | null;
  message: ComponentProps<typeof FeedbackStatus>['message'];
  tone: 'success' | 'error';
  children: ReactNode;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const { ThumbnailImage } = useImageComponents();
  return (
    <section className="c-basic-cover" aria-labelledby="basic-cover-title">
      <div className="c-basic-cover__head">
        <div className="c-basic-cover__title">
          <h3 id="basic-cover-title">{translateCopy("packagecovercontrol.workCover")}</h3>
          <HelpHint label={translateCopy("packagecovercontrol.workCover")} size="compact">
            <p>{translateCopy("packagecovercontrol.shownOnDirectoryCardsCroppedTo169From")}</p>
            <p>{translateCopy("packagecovercontrol.withoutACoverThePublicDirectoryUsesTheFirst")}</p>
          </HelpHint>
        </div>
        <FeedbackStatus
          className="w-0 flex-1"
          label={translateCopy("packagecovercontrol.workCoverActions")}
          message={message}
          tone={tone}
        />
      </div>
      <div className={`c-basic-cover__body${cover ? '' : ' c-basic-cover__body--empty'}`}>
        <div className="c-basic-cover__preview">
          {cover ? (
            <ThumbnailImage
              source={{
                url: draftAssetPreviewPath(cover.previewTarget),
                width: cover.width,
                height: cover.height,
              }}
              alt=""
              fill
              sizes="10rem"
              unoptimized
              fallback={<span>{translateCopy("packagecovercontrol.coverFailedToLoad")}</span>}
            />
          ) : (
            <span>{translateCopy("packagecovercontrol.noWorkCoverSet")}</span>
          )}
        </div>
        {cover ? (
          <div className="c-basic-cover__metadata">
            <code className="c-mono">{WORKSHOP_DYMOD_COVER_ASSET_PATH}</code>
            <span>
              {cover.width} × {cover.height}{' '}
              <span className="c-basic-cover__bytes">· {formatBytes(cover.byteLength, locale)}</span>
            </span>
          </div>
        ) : null}
        <div className="c-basic-cover__actions">{children}</div>
      </div>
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
  const [message, setMessage] = useState<FailureMessage | null>(null);
  // A removal failure stays inside the still-open confirmation; it moves to the page status once the dialog closes.
  const [removeError, setRemoveError] = useState<FailureMessage | null>(null);
  const presentMessage = (failure: FailureMessage | null) => presentAuthoringFailureNotice(failure, messages, locale);
  const renderedMessage = presentMessage(message);
  const [messageTone, setMessageTone] = useState<'success' | 'error'>('success');
  const cover = findCover(controller.snapshot.value);

  const saveMessage = presentDraftSaveMessage(controller.snapshot.message, locale);
  const committedRefreshFailed = message !== null && 'messageKey' in message && (
    message.messageKey === 'packagecovercontrol.coverUpdatedRefreshFailed'
    || message.messageKey === 'packagecovercontrol.coverRemovedRefreshFailed'
  );
  const statusMessage = committedRefreshFailed
    ? renderedMessage
    : saveMessage ?? renderedMessage;

  function uploadCover(
    file: File,
    onProgress: (percentage: number) => void,
  ): Promise<void> {
    return runPromise(Effect.gen(function* () {
      setMessage(null);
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
          onProgress,
        }));
        return { revision: outcome.attached.revision };
      }))));
      setMessageTone('success');
      setMessage({ messageKey: controller.readSnapshot().message
        ? 'packagecovercontrol.coverUpdatedRefreshFailed'
        : 'packagecovercontrol.coverUpdated' });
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
        message={statusMessage}
        tone={saveMessage || committedRefreshFailed ? 'error' : messageTone}
      >
        {cover ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={removing}
            onClick={() => setRemoveOpen(true)}
          >
            {translateCopy("packagecovercontrol.remove")}</Button>
        ) : null}
        <ImageQuickUpload
          ariaLabel={translateCopy("packagecovercontrol.uploadWorkCover")}
          pickerAriaLabel={translateCopy("packagecovercontrol.selectCoverImage")}
          dialogDescription={translateCopy("packagecovercontrol.shownOnDirectoryCardsCroppedTo169From")}
          disabled={false}
          onUpload={uploadCover}
          presentation="dialog"
        />
      </CoverPanel>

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
