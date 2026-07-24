'use client';

import { Button } from '@daoyuan/ui/button';
import {
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
} from 'react';

import {
  WORKSHOP_IMAGE_ACCEPT,
  pickImageFile,
} from '../assets/asset-files';

export const DEFAULT_PORTRAIT_ASSET_PATH = 'assets/portrait.webp';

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

interface PortraitQuickUploadProps {
  disabled: boolean;
  onUpload: (
    file: File,
    path: string,
    onProgress: (percentage: number) => void,
  ) => Promise<string>;
  onUploaded: (assetId: string) => void;
}

export function PortraitQuickUpload({
  disabled,
  onUpload,
  onUploaded,
}: PortraitQuickUploadProps) {
  const [file, setFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [pending, setPending] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);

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

  async function upload() {
    if (!file || disabled || pending) return;

    setPending(true);
    setProgress(0);
    setMessage(null);
    try {
      const assetId = await onUpload(file, DEFAULT_PORTRAIT_ASSET_PATH, setProgress);
      onUploaded(assetId);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '图片上传失败');
      setProgress(null);
    } finally {
      setPending(false);
    }
  }

  const uploadLabel = pending
    ? progress !== null && progress < 100
      ? `正在上传 ${Math.round(progress)}%`
      : '正在处理…'
    : '上传';

  return (
    <section className="c-entries-picker__quick-upload" aria-label="上传主肖像">
      <div
        className={`c-entries-picker__quick-drop${dragActive ? ' is-active' : ''}`}
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled || pending}
        aria-label="选择主肖像图片"
        onClick={openFilePicker}
        onKeyDown={handleDropzoneKeyDown}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <input
          ref={fileInputRef}
          className="c-entries-picker__quick-input"
          type="file"
          accept={WORKSHOP_IMAGE_ACCEPT}
          disabled={disabled || pending}
          tabIndex={-1}
          aria-hidden="true"
          onChange={chooseFile}
        />
        <span className="c-entries-picker__quick-icon" aria-hidden="true">
          <ImageUploadGlyph />
        </span>
        <span className={file ? 'c-entries-picker__quick-file' : undefined}>
          {file?.name ?? '拖拽图片到这里，或点击选择'}
        </span>
      </div>
      <div className="c-entries-picker__quick-action">
        <Button
          type="button"
          disabled={disabled || pending || !file}
          onClick={() => void upload()}
        >
          {uploadLabel}
        </Button>
      </div>
      {message ? (
        <p className="c-entries-picker__quick-message" role="alert">{message}</p>
      ) : null}
    </section>
  );
}
