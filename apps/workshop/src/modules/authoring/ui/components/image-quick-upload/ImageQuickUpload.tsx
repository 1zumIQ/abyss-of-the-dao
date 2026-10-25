'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/authoring/ui/messages';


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
import { presentWorkshopAuthoringFailure } from '../../api/request';
import { imageUploadFailureStep } from '../../api/image-upload-step';
import { workshopAuthoringFailureDetails } from '../../failures';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';

import './image-quick-upload.css';

type FailureMessage = Readonly<{ error: unknown; fallbackKey: keyof typeof messages.en }>
  | Readonly<{ messageKey: keyof typeof messages.en }>;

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
  size?: 'default' | 'compact';
}

export function ImageQuickUpload({
  ariaLabel,
  pickerAriaLabel,
  disabled,
  onUpload,
  size = 'default',
}: ImageQuickUploadProps) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const [file, setFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [pending, setPending] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState<FailureMessage | null>(null);
  const renderedMessage = message === null
    ? null
    : 'messageKey' in message
      ? translateCopy(message.messageKey)
      : presentWorkshopAuthoringFailure(message.error, translateCopy(message.fallbackKey), locale);
  const failureDetails = message !== null && 'error' in message
    ? workshopAuthoringFailureDetails(message.error, imageUploadFailureStep(message.error) ?? 'attach_image')
    : null;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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

  async function submit() {
    if (!file || disabled || pending) return;
    setPending(true);
    setProgress(0);
    setMessage(null);
    try {
      await onUpload(file, (nextProgress) => {
        if (mountedRef.current) setProgress(nextProgress);
      });
      if (!mountedRef.current) return;
      setFile(null);
      setProgress(null);
    } catch (error) {
      if (!mountedRef.current) return;
      setMessage({ error, fallbackKey: "imagequickupload.imageUploadFailed" });
      setProgress(null);
    } finally {
      if (mountedRef.current) setPending(false);
    }
  }

  const uploadLabel = pending
    ? progress !== null && progress < 100
      ? translateCopy("imagequickupload.uploading", { value1: String(Math.round(progress)) })
      : translateCopy("imagequickupload.processing")
    : translateCopy("imagequickupload.upload");

  return (
    <section className="c-image-upload" data-size={size} aria-label={ariaLabel}>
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
          variant={size === 'compact' ? 'outline' : 'default'}
          size={size === 'compact' ? 'sm' : 'default'}
          disabled={disabled || pending || !file}
          onClick={() => void submit()}
        >
          {uploadLabel}
        </Button>
      </div>
    </section>
  );
}
