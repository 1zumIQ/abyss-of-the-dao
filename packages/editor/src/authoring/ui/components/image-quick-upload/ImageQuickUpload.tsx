'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '../../messages';


import { FeedbackHint } from '@daoyuan/ui/feedback';
import { Button } from '@daoyuan/ui/button';
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
} from 'react';

import {
  WORKSHOP_IMAGE_ACCEPT,
  pickImageFile,
} from '../../editor/assets/asset-files';
import { imageUploadFailureStep } from '../../api/image-upload-step';
import { presentAuthoringFailureNotice, workshopAuthoringFailureDetails, type AuthoringFailureNotice } from '../../failures';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import {
  WorkshopModalContent,
  WorkshopModalDescription,
  WorkshopModalTitle,
  WorkshopOverlayBody,
  WorkshopOverlayHeader,
} from '@daoyuan/workshop-client/shell/WorkshopOverlay';
import { Dialog } from '@daoyuan/ui/dialog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import './image-quick-upload.css';

type FailureMessage = AuthoringFailureNotice<keyof typeof messages.en>;

function ImageUploadGlyph() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export interface ImageQuickUploadProps {
  ariaLabel: string;
  pickerAriaLabel: string;
  disabled: boolean;
  onUpload: (
    file: File,
    onProgress: (percentage: number) => void,
  ) => Promise<void>;
  presentation?: 'inline' | 'dialog';
  dialogDescription?: string;
}

export function ImageQuickUpload({
  ariaLabel,
  pickerAriaLabel,
  disabled,
  onUpload,
  presentation = 'inline',
  dialogDescription,
}: ImageQuickUploadProps) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const [file, setFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [pending, setPending] = useState(false);
  const [open, setOpen] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState<FailureMessage | null>(null);
  const renderedMessage = presentAuthoringFailureNotice(message, messages, locale);
  const failureDetails = message !== null && 'error' in message
    ? workshopAuthoringFailureDetails(message.error, imageUploadFailureStep(message.error) ?? 'attach_image')
    : null;
  const uploadTriggerRef = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  function changeOpen(nextOpen: boolean) {
    if (pending) return;
    dragDepth.current = 0;
    setFile(null);
    setDragActive(false);
    setProgress(null);
    setMessage(null);
    setOpen(nextOpen);
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const picked = pickImageFile(event.currentTarget.files);
    event.currentTarget.value = '';
    if (!picked || disabled || pending) return;
    setFile(picked);
    setMessage(null);
  }

  function openFilePicker() {
    if (!disabled && !pending) fileInputRef.current?.click();
  }

  function handleDropzoneKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    openFilePicker();
  }

  function handleDragEnter(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    dragDepth.current += 1;
    if (!disabled && !pending) setDragActive(true);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
  }

  function handleDragLeave() {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragActive(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    dragDepth.current = 0;
    setDragActive(false);
    if (disabled || pending) return;
    const picked = pickImageFile(event.dataTransfer.files);
    if (!picked) return;
    setFile(picked);
    setMessage(null);
  }

  function submit() {
    return runPromise(Effect.gen(function* () {
      if (!file || disabled || pending) return;
      setPending(true);
      setProgress(0);
      setMessage(null);
      return yield* Effect.gen(function* () {
        yield* awaitPort(onUpload(file, (nextProgress) => {
          if (mountedRef.current) setProgress(nextProgress);
        }));
        if (!mountedRef.current) return;
        setFile(null);
        setProgress(null);
        if (presentation === 'dialog') setOpen(false);
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          if (!mountedRef.current) return;
          setMessage({ error, fallbackKey: "imagequickupload.imageUploadFailed" });
          setProgress(null);
        })),
        Effect.ensuring(Effect.sync(() => {
          if (mountedRef.current) setPending(false);
        })),
      );
    }));
  }

  const uploadLabel = pending
    ? progress !== null && progress < 100
      ? translateCopy("imagequickupload.uploading", { value1: String(Math.round(progress)) })
      : translateCopy("imagequickupload.processing")
    : translateCopy("imagequickupload.upload");

  const content = (
    <section className="c-image-upload" aria-label={ariaLabel}>
      <div
        className={`c-dropzone c-image-upload__drop${dragActive ? ' is-active' : ''}`}
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled || pending}
        aria-label={pickerAriaLabel}
        onClick={openFilePicker}
        onKeyDown={handleDropzoneKeyDown}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <input
          ref={fileInputRef}
          className="c-image-upload__input"
          type="file"
          accept={WORKSHOP_IMAGE_ACCEPT}
          disabled={disabled || pending}
          tabIndex={-1}
          aria-hidden="true"
          onChange={chooseFile}
        />
        <span className="c-dropzone__icon c-image-upload__icon" aria-hidden="true">
          <ImageUploadGlyph />
        </span>
        <span className={file ? 'c-image-upload__file' : undefined}>
          {file?.name ?? translateCopy("imagequickupload.dropAnImageHereOrClickToSelectOne")}
        </span>
      </div>
      <div className="c-image-upload__action">
        <FeedbackHint label={ariaLabel} message={renderedMessage}>
          {failureDetails ? <FailureDetails {...failureDetails} /> : null}
        </FeedbackHint>
        <Button
          type="button"
          disabled={disabled || pending || !file}
          onClick={() => void submit()}
        >
          {uploadLabel}
        </Button>
      </div>
    </section>
  );

  if (presentation === 'inline') return content;

  return (
    <>
      <Button
        ref={uploadTriggerRef}
        type="button"
        variant="outline"
        size="sm"
        aria-haspopup="dialog"
        disabled={disabled || pending}
        onClick={() => changeOpen(true)}
      >
        {translateCopy("imagequickupload.upload")}
      </Button>
      <Dialog open={open} onOpenChange={changeOpen}>
        {open ? (
          <WorkshopModalContent
            className="c-image-upload__dialog"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (uploadTriggerRef.current?.isConnected) {
                uploadTriggerRef.current.focus({ preventScroll: true });
              }
            }}
          >
            <WorkshopOverlayHeader>
              <WorkshopModalTitle>{ariaLabel}</WorkshopModalTitle>
              {dialogDescription ? <WorkshopModalDescription>{dialogDescription}</WorkshopModalDescription> : null}
            </WorkshopOverlayHeader>
            <WorkshopOverlayBody>{content}</WorkshopOverlayBody>
          </WorkshopModalContent>
        ) : null}
      </Dialog>
    </>
  );
}
