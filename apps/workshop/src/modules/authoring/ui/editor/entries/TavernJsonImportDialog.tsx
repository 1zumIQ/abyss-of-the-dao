'use client';

import { Button } from '@daoyuan/ui/button';
import { Field, FieldDescription, FieldLabel } from '@daoyuan/ui/field';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import { FeedbackHint, InputFeedback } from '@daoyuan/ui/feedback';
import { InputGroupInput } from '@daoyuan/ui/input-group';
import { Textarea } from '@daoyuan/ui/textarea';
import { useRef, useState, type ChangeEvent } from 'react';

import {
  parseTavernJsonImport,
  WORKSHOP_TAVERN_JSON_IMPORT_MAX_BYTES,
  type TavernJsonImportEntryCandidateV1,
  type TavernJsonImportExistingEntry,
  type TavernJsonImportModeV1,
  type TavernJsonImportPreview,
} from '@/modules/authoring/domain';
import {
  WorkshopModal,
  WorkshopModalClose,
  WorkshopModalContent,
  WorkshopModalDescription,
  WorkshopModalTitle,
  WorkshopOverlayBody,
  WorkshopOverlayFooter,
  WorkshopOverlayHeader,
} from '@/modules/shell/ui/WorkshopOverlay';

import { presentWorkshopAuthoringFailure } from '../../api/request';
import { ConfirmDialog } from '../../components/confirm-dialog';

const FORMAT_COPY = {
  worldbook: '完整世界书',
  'regex-single': '单个 Regex',
  'regex-batch': '批量 Regex',
} as const;

export type TavernJsonImportCommitInput = Readonly<{
  mode: TavernJsonImportModeV1;
  entries: readonly TavernJsonImportEntryCandidateV1[];
}>;

export interface TavernJsonImportDialogProps {
  existingEntries: readonly TavernJsonImportExistingEntry[];
  importing: boolean;
  open: boolean;
  onImport: (input: TavernJsonImportCommitInput) => Promise<void>;
  onOpenChange: (open: boolean) => void;
}

type TavernJsonImportSessionProps = Omit<
  TavernJsonImportDialogProps,
  'open' | 'onOpenChange'
>;

function TavernJsonImportSession({
  existingEntries,
  importing,
  onImport,
}: TavernJsonImportSessionProps) {
  const [mode, setMode] = useState<TavernJsonImportModeV1>('append');
  const [source, setSource] = useState('');
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [preview, setPreview] = useState<TavernJsonImportPreview | null>(null);
  const [replaceConfirmationOpen, setReplaceConfirmationOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const fileReadSequence = useRef(0);
  const busy = importing || submitting;

  async function readFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    const sequence = ++fileReadSequence.current;
    setSourceError(null);
    if (file.size > WORKSHOP_TAVERN_JSON_IMPORT_MAX_BYTES) {
      setSource('');
      setSourceError('所选 Tavern JSON 超过 16 MiB 导入上限。');
      return;
    }
    try {
      const bytes = await file.arrayBuffer();
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (sequence !== fileReadSequence.current) return;
      setSource(text);
    } catch {
      if (sequence !== fileReadSequence.current) return;
      setSource('');
      setSourceError('无法按 UTF-8 读取所选 JSON 文件。');
    }
  }

  function createPreview(): void {
    setSubmitError(null);
    setPreview(parseTavernJsonImport(source, { mode, existingEntries }));
  }

  async function submitImport(): Promise<void> {
    if (!preview?.canImport || busy) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await onImport({ mode, entries: preview.entries });
    } catch (error) {
      setReplaceConfirmationOpen(false);
      setSubmitError(presentWorkshopAuthoringFailure(error, '无法导入 Tavern JSON'));
    } finally {
      setSubmitting(false);
    }
  }

  const errors = preview?.issues.filter((item) => item.severity === 'error') ?? [];
  const warnings = preview?.issues.filter((item) => item.severity === 'warning') ?? [];

  return (
    <WorkshopModalContent
      className="c-entries-import"
      onEscapeKeyDown={(event) => {
        if (busy) event.preventDefault();
      }}
      onInteractOutside={(event) => {
        if (busy) event.preventDefault();
      }}
    >
      <WorkshopOverlayHeader>
        <WorkshopModalTitle>导入 Tavern JSON</WorkshopModalTitle>
        <WorkshopModalDescription>
          支持 SillyTavern 完整世界书、单个 Regex 与当前批量 Regex 导出。原始 JSON 只在本次浏览器会话中解析。
        </WorkshopModalDescription>
      </WorkshopOverlayHeader>

      <WorkshopOverlayBody className="c-entries-import__body">
        {preview === null ? (
          <div className="c-entries-import__input">
            {existingEntries.length > 0 ? (
              <Field>
                <FieldLabel htmlFor="tavern-json-import-mode">导入模式</FieldLabel>
                <NativeSelect
                  id="tavern-json-import-mode"
                  aria-label="导入模式"
                  value={mode}
                  disabled={busy}
                  onChange={(event) => setMode(event.currentTarget.value as TavernJsonImportModeV1)}
                >
                  <NativeSelectOption value="append">追加到现有条目</NativeSelectOption>
                  <NativeSelectOption value="replace">覆盖现有条目</NativeSelectOption>
                </NativeSelect>
                <FieldDescription>
                  覆盖只替换世界书、角色、Regex 及其顺序，不会改动草稿的其他区域。
                </FieldDescription>
              </Field>
            ) : null}

            <Field>
              <FieldLabel htmlFor="tavern-json-import-file">选择 Tavern JSON 文件</FieldLabel>
              <InputFeedback label="Tavern JSON 文件" message={sourceError} descriptionId="tavern-json-source-error">
                <InputGroupInput
                  id="tavern-json-import-file"
                  className="c-entries-import__file"
                  type="file"
                  accept=".json,application/json"
                  aria-invalid={sourceError ? true : undefined}
                  aria-describedby={sourceError ? 'tavern-json-source-error' : undefined}
                  disabled={busy}
                  onChange={(event) => void readFile(event)}
                />
              </InputFeedback>
            </Field>

            <Field>
              <FieldLabel htmlFor="tavern-json-import-source">粘贴 Tavern JSON</FieldLabel>
              <Textarea
                id="tavern-json-import-source"
                className="c-entries-import__source c-mono"
                value={source}
                disabled={busy}
                placeholder="粘贴 SillyTavern 导出的 JSON 内容"
                spellCheck={false}
                onChange={(event) => {
                  fileReadSequence.current += 1;
                  setSource(event.currentTarget.value);
                  setSourceError(null);
                }}
              />
              <FieldDescription>最多 16 MiB；预览前不会修改当前草稿。</FieldDescription>
            </Field>
          </div>
        ) : (
          <div className="c-entries-import__preview">
            <dl className="c-entries-import__summary">
              <div>
                <dt>来源格式</dt>
                <dd>{preview.format ? FORMAT_COPY[preview.format] : '无法识别'}</dd>
              </div>
              <div>
                <dt>目标模式</dt>
                <dd>{mode === 'append' ? '追加' : '覆盖'}</dd>
              </div>
              <div>
                <dt>预计生成</dt>
                <dd>{preview.counts.total} 个条目</dd>
              </div>
              <div>
                <dt>类型</dt>
                <dd>世界书 {preview.counts.worldbook} 个 · Regex {preview.counts.regex} 个</dd>
              </div>
            </dl>

            {errors.length > 0 ? (
              <section className="c-entries-import__issues c-entries-import__issues--error" role="alert" aria-label="无法导入">
                <h3>无法导入</h3>
                <ul>
                  {errors.map((item, index) => (
                    <li key={`${item.code}:${item.path}:${index}`}>
                      <code>{item.path || '顶层'}</code>
                      <span>{item.message}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {warnings.length > 0 ? (
              <section className="c-entries-import__issues c-entries-import__issues--warning" role="status" aria-label="需要检查的转换">
                <h3>需要检查</h3>
                <ul>
                  {warnings.map((item, index) => (
                    <li key={`${item.code}:${item.path}:${index}`}>
                      <code>{item.path || '顶层'}</code>
                      <span>{item.message}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {preview.canImport && warnings.length === 0 ? (
              <p className="c-entries-import__ready" role="status">没有发现需要人工处理的字段。</p>
            ) : null}
          </div>
        )}
      </WorkshopOverlayBody>

      <WorkshopOverlayFooter>
        <FeedbackHint label="Tavern JSON 导入" message={submitError} />
        {preview === null ? (
          <>
            <WorkshopModalClose asChild>
              <Button type="button" variant="outline" disabled={busy}>取消导入</Button>
            </WorkshopModalClose>
            <Button
              type="button"
              disabled={busy || source.length === 0 || sourceError !== null}
              onClick={createPreview}
            >
              预览转换结果
            </Button>
          </>
        ) : (
          <>
            <WorkshopModalClose asChild>
              <Button type="button" variant="outline" disabled={busy}>取消导入</Button>
            </WorkshopModalClose>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setPreview(null);
                setSubmitError(null);
              }}
            >
              返回修改
            </Button>
            {preview.canImport ? (
              <Button
                type="button"
                variant={mode === 'replace' ? 'destructive' : 'default'}
                disabled={busy}
                onClick={() => {
                  if (mode === 'replace') setReplaceConfirmationOpen(true);
                  else void submitImport();
                }}
              >
                {busy
                  ? '正在导入…'
                  : mode === 'replace'
                    ? '继续覆盖'
                    : `追加 ${preview.counts.total} 个条目`}
              </Button>
            ) : null}
          </>
        )}
      </WorkshopOverlayFooter>

      <ConfirmDialog
        open={replaceConfirmationOpen}
        onOpenChange={(nextOpen) => {
          if (!busy) setReplaceConfirmationOpen(nextOpen);
        }}
        title="覆盖现有条目？"
        description={`这会移除 ${existingEntries.length} 个现有条目，并写入 ${preview?.counts.total ?? 0} 个导入条目。草稿其他区域保持不变。`}
        confirmLabel="确认覆盖"
        destructive
        busy={busy}
        onConfirm={() => void submitImport()}
      />
    </WorkshopModalContent>
  );
}

export function TavernJsonImportDialog({
  existingEntries,
  importing,
  open,
  onImport,
  onOpenChange,
}: TavernJsonImportDialogProps) {
  return (
    <WorkshopModal
      open={open}
      onOpenChange={(nextOpen) => {
        if (!importing || nextOpen) onOpenChange(nextOpen);
      }}
    >
      {open ? (
        <TavernJsonImportSession
          existingEntries={existingEntries}
          importing={importing}
          onImport={onImport}
        />
      ) : null}
    </WorkshopModal>
  );
}
