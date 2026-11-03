'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '../messages';

import { Button } from '@daoyuan/ui/button';
import { FileUp, LoaderCircle, Upload } from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import {
  WorkshopModal,
  WorkshopModalContent,
  WorkshopModalDescription,
  WorkshopModalTitle,
  WorkshopOverlayBody,
  WorkshopOverlayHeader,
} from '@daoyuan/workshop-client/shell/WorkshopOverlay';

import { WORKSHOP_EDITOR_ENTRY_MAX_BYTES } from '@daoyuan/editor/authoring/domain';
import { formatBytes } from '@daoyuan/editor/authoring/ui/editor/assets/asset-files';

type ScriptFileKind = 'javascript' | 'json';

type ScriptFileUploadProps = Readonly<{
  disabled: boolean;
  id: string;
  kind: ScriptFileKind;
  onImport: (text: string) => void;
}>;

const fileKinds = {
  javascript: { accept: '.js,.mjs,.cjs,text/javascript', extension: /\.[cm]?js$/iu },
  json: { accept: '.json,application/json', extension: /\.json$/iu },
} as const;

/** Reads local source into an inert editor; importing never evaluates the file. */
export function ScriptFileUpload({ disabled, id, kind, onImport }: ScriptFileUploadProps) {
  const translateCopy = useTranslations(messages);
  const inputRef = useRef<HTMLInputElement>(null);
  const sequence = useRef(0);
  const depth = useRef(0);
  const [open, setOpen] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<Readonly<{ key: 'scriptfileupload.fileType' | 'scriptfileupload.fileSize' | 'scriptfileupload.readError' }> | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const busy = disabled || reading;
  const fileKind = fileKinds[kind];
  const kindLabel = translateCopy(kind === 'json' ? "scriptfileupload.json" : "scriptfileupload.javascript");
  const sizeLimit = formatBytes(WORKSHOP_EDITOR_ENTRY_MAX_BYTES);
  const errorId = `${id}-error`;
  useEffect(() => () => { sequence.current += 1; }, []);

  function clearInput(): void {
    if (inputRef.current) inputRef.current.value = '';
  }

  function close(): void {
    sequence.current += 1;
    depth.current = 0;
    setOpen(false);
    setFileName(null);
    setReading(false);
    setError(null);
    setDragActive(false);
    clearInput();
  }

  function changeOpen(nextOpen: boolean): void {
    if (!nextOpen) {
      close();
      return;
    }
    setFileName(null);
    setReading(false);
    setError(null);
    setDragActive(false);
    setOpen(true);
  }

  async function read(selected: File): Promise<void> {
    const current = ++sequence.current;
    setDragActive(false);
    setError(null);
    setFileName(selected.name);
    if (!fileKind.extension.test(selected.name)) {
      setError({ key: 'scriptfileupload.fileType' });
      clearInput();
      return;
    }
    if (selected.size === 0 || selected.size > WORKSHOP_EDITOR_ENTRY_MAX_BYTES) {
      setError({ key: 'scriptfileupload.fileSize' });
      clearInput();
      return;
    }
    setReading(true);
    let text: string;
    try {
      const buffer = await selected.arrayBuffer();
      if (current !== sequence.current) return;
      text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      if (current !== sequence.current) return;
      setError({ key: 'scriptfileupload.readError' });
      setReading(false);
      clearInput();
      return;
    }
    onImport(text);
    close();
  }

  function drop(event: DragEvent<HTMLButtonElement>): void {
    event.preventDefault();
    depth.current = 0;
    setDragActive(false);
    if (busy) return;
    const selected = event.dataTransfer.files[0];
    if (selected) void read(selected);
  }

  return (
    <>
      <Button
        type="button"
        size="icon-sm"
        variant="outline"
        className="c-script-upload__trigger"
        aria-haspopup="dialog"
        aria-label={translateCopy("scriptfileupload.group", { value1: kindLabel })}
        title={translateCopy("scriptfileupload.group", { value1: kindLabel })}
        disabled={disabled}
        onClick={() => changeOpen(true)}
      >
        <Upload aria-hidden="true" />
      </Button>
      <WorkshopModal open={open} onOpenChange={changeOpen}>
        {open ? (
          <WorkshopModalContent className="c-script-upload__dialog">
            <WorkshopOverlayHeader>
              <WorkshopModalTitle>{translateCopy("scriptfileupload.dialogTitle", { value1: kindLabel })}</WorkshopModalTitle>
              <WorkshopModalDescription>
                {translateCopy(kind === 'json' ? "scriptfileupload.jsonDescription" : "scriptfileupload.javascriptDescription", { value1: sizeLimit })}
              </WorkshopModalDescription>
            </WorkshopOverlayHeader>
            <WorkshopOverlayBody>
              <input
                ref={inputRef}
                className="sr-only"
                id={id}
                type="file"
                tabIndex={-1}
                accept={fileKind.accept}
                disabled={busy}
                aria-describedby={error ? errorId : undefined}
                aria-label={translateCopy("scriptfileupload.selectFile", { value1: kindLabel })}
                onChange={(event) => {
                  const selected = event.currentTarget.files?.[0];
                  if (selected) void read(selected);
                }}
              />
              <button
                type="button"
                className={`c-dropzone c-script-upload__drop${dragActive ? ' is-active' : ''}`}
                disabled={busy}
                aria-busy={reading}
                aria-describedby={error ? errorId : undefined}
                aria-label={translateCopy("scriptfileupload.dropOrSelect", { value1: kindLabel })}
                onClick={() => inputRef.current?.click()}
                onDragEnter={(event) => { event.preventDefault(); if (!busy) { depth.current += 1; setDragActive(true); } }}
                onDragOver={(event) => { event.preventDefault(); }}
                onDragLeave={() => { depth.current = Math.max(0, depth.current - 1); if (depth.current === 0) setDragActive(false); }}
                onDrop={drop}
              >
                <span className="c-dropzone__icon">
                  {reading ? <LoaderCircle className="c-script-upload__spinner" aria-hidden="true" /> : <FileUp aria-hidden="true" />}
                </span>
                <span className="c-script-upload__copy">
                  <strong>{fileName ?? translateCopy("scriptfileupload.dropOrSelect", { value1: kindLabel })}</strong>
                  <small>{reading ? translateCopy("scriptfileupload.reading") : translateCopy("scriptfileupload.select")}</small>
                </span>
              </button>
              {error ? <p className="c-script-upload__error" id={errorId} role="alert">{translateCopy(error.key, error.key === 'scriptfileupload.fileType' ? { value1: kindLabel } : error.key === 'scriptfileupload.fileSize' ? { value1: kindLabel, value2: sizeLimit } : undefined)}</p> : null}
            </WorkshopOverlayBody>
          </WorkshopModalContent>
        ) : null}
      </WorkshopModal>
    </>
  );
}
