'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { Button } from '@daoyuan/ui/button';
import { FeedbackStatus } from '@daoyuan/ui/feedback';
import { useState } from 'react';

import { WORKSHOP_COVER_ASSET_PATH } from '@daoyuan/domain/assets';
import type { WorkshopAuthoringAssetsReadModelV1 } from '@daoyuan/editor/authoring/domain';
import { useImageComponents } from '@daoyuan/ui/image/components';
import { HelpHint } from '@daoyuan/ui/help-hint';

import { ConfirmDialog } from '@daoyuan/workshop-client/shell/ConfirmDialog';
import { ImageQuickUpload } from '../../components/image-quick-upload';
import {
  deleteCover,
} from '../../api/assets';
import { draftAssetPreviewPath } from '../../api/asset-preview';
import { uploadAndAttachImage } from '../../api/image-upload';
import { presentWorkshopAuthoringFailure } from '../../api/request';
import { presentDraftSaveMessage } from '../../failures';
import { useDraftAssets } from '../use-draft-assets';

type FailureMessage = Readonly<{ error: unknown; fallbackKey: keyof typeof messages.en }>
  | Readonly<{ messageKey: keyof typeof messages.en }>;

interface PackageCoverControlProps {
  editable: boolean;
  initial: WorkshopAuthoringAssetsReadModelV1;
}

function formatBytes(byteLength: number, locale: import('@daoyuan/i18n/core').Locale): string {
  return new Intl.NumberFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    style: 'unit',
    unit: 'kilobyte',
    unitDisplay: 'short',
    maximumFractionDigits: 1,
  }).format(byteLength / 1_024);
}

export function PackageCoverControl({
  editable,
  initial,
}: PackageCoverControlProps) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const { ThumbnailImage } = useImageComponents();
  const controller = useDraftAssets(initial);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [message, setMessage] = useState<FailureMessage | null>(null);
  // A removal failure stays inside the still-open confirmation; it moves to the page status once the dialog closes.
  const [removeError, setRemoveError] = useState<FailureMessage | null>(null);
  const presentMessage = (failure: FailureMessage | null) => failure === null
    ? null
    : 'messageKey' in failure
      ? translateCopy(failure.messageKey)
      : presentWorkshopAuthoringFailure(failure.error, translateCopy(failure.fallbackKey), locale);
  const renderedMessage = presentMessage(message);
  const [messageTone, setMessageTone] = useState<'success' | 'error'>('success');
  const cover = controller.snapshot.value.find(
    (asset) => asset.path === WORKSHOP_COVER_ASSET_PATH,
  ) ?? null;

  const saveMessage = presentDraftSaveMessage(controller.snapshot.message, locale);
  const committedRefreshFailed = message !== null && 'messageKey' in message && (
    message.messageKey === 'packagecovercontrol.coverUpdatedRefreshFailed'
    || message.messageKey === 'packagecovercontrol.coverRemovedRefreshFailed'
  );
  const statusMessage = committedRefreshFailed
    ? renderedMessage
    : saveMessage ?? renderedMessage;

  async function uploadCover(
    file: File,
    onProgress: (percentage: number) => void,
  ): Promise<void> {
    setMessage(null);
    await controller.structural('attach_image', async (expectedRevision) => {
      const outcome = await uploadAndAttachImage({
        file,
        draftId: initial.draftId,
        expectedRevision,
        operation: cover
          ? { kind: 'replace', assetId: cover.assetId }
          : {
              kind: 'create',
              label: translateCopy("packagecovercontrol.packageCover"),
              path: WORKSHOP_COVER_ASSET_PATH,
            },
        onProgress,
      });
      return { revision: outcome.attached.revision };
    });
    setMessageTone('success');
    setMessage({ messageKey: controller.readSnapshot().message
      ? 'packagecovercontrol.coverUpdatedRefreshFailed'
      : 'packagecovercontrol.coverUpdated' });
  }

  async function removeCurrentCover() {
    if (!cover || removing) return;
    setRemoving(true);
    setMessage(null);
    setRemoveError(null);
    try {
      await controller.structural('delete_draft_cover', async (expectedRevision) => {
        const result = await deleteCover({
          draftId: initial.draftId,
          assetId: cover.assetId,
          expectedRevision,
        });
        return { revision: result.revision };
      });
      setRemoveOpen(false);
      setMessageTone('success');
      setMessage({ messageKey: controller.readSnapshot().message
        ? 'packagecovercontrol.coverRemovedRefreshFailed'
        : 'packagecovercontrol.coverRemoved' });
    } catch (error) {
      setRemoveError({ error, fallbackKey: "packagecovercontrol.theCoverCouldNotBeRemoved" });
    } finally {
      setRemoving(false);
    }
  }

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
          message={statusMessage}
          tone={saveMessage || committedRefreshFailed ? 'error' : messageTone}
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
            <code className="c-mono">{WORKSHOP_COVER_ASSET_PATH}</code>
            <span>
              {cover.width} × {cover.height}{' '}
              <span className="c-basic-cover__bytes">· {formatBytes(cover.byteLength, locale)}</span>
            </span>
          </div>
        ) : null}
        <div className="c-basic-cover__actions">
          {cover ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!editable || removing}
              onClick={() => setRemoveOpen(true)}
            >
              {translateCopy("packagecovercontrol.remove")}</Button>
          ) : null}
          <ImageQuickUpload
            ariaLabel={translateCopy("packagecovercontrol.uploadWorkCover")}
            pickerAriaLabel={translateCopy("packagecovercontrol.selectCoverImage")}
            dialogDescription={translateCopy("packagecovercontrol.shownOnDirectoryCardsCroppedTo169From")}
            disabled={!editable}
            onUpload={uploadCover}
            presentation="dialog"
          />
        </div>
      </div>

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
    </section>
  );
}
