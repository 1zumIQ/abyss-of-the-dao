'use client';

import { useState } from 'react';
import { Button } from '@daoyuan/ui/button';
import { WorkshopFailureDetails } from '@/modules/shell/ui/WorkshopFailureDetails';
import {
  WorkshopModal, WorkshopModalClose, WorkshopModalContent,
  WorkshopModalTitle, WorkshopModalDescription,
  WorkshopOverlayHeader, WorkshopOverlayBody, WorkshopOverlayFooter,
} from '@/modules/shell/ui/WorkshopOverlay';

import { ConfirmDialog } from '../components/confirm-dialog';
import {
  useDraftCoordinatorSelector,
  useDraftDiscardAndReload,
  useDraftSavePendingChanges,
  type DraftCoordinatorSnapshot,
} from '../state';

const STATE_COPY = {
  clean: '已保存',
  dirty: '有未保存更改',
  saving: '正在保存…',
  reconciling: '正在确认更改…',
  conflict: '需要重新读取',
  error: '保存失败，点击重试',
} as const;

const COMPACT_STATE_COPY = {
  clean: '已保存',
  dirty: '未保存',
  saving: '保存中…',
  reconciling: '确认中…',
  conflict: '需要重新读取',
  error: '重试保存',
} as const satisfies Record<keyof typeof STATE_COPY, string>;

type SaveState = keyof typeof STATE_COPY;

function selectSaveState(snapshot: DraftCoordinatorSnapshot): SaveState {
  const sectionStates = Object.values(snapshot.sections);
  return snapshot.blocked
    ? 'conflict'
    : sectionStates.find(({ state }) => state === 'saving')?.state
      ?? sectionStates.find(({ state }) => state === 'reconciling')?.state
      ?? sectionStates.find(({ state }) => state === 'error')?.state
      ?? sectionStates.find(({ state }) => state === 'dirty')?.state
      ?? 'clean';
}

function selectSaveFailure(snapshot: DraftCoordinatorSnapshot) {
  const failures = Object.values(snapshot.sections).filter(({ state, message }) => (
    (state === 'error' || state === 'conflict') && message
  ));
  return failures.find(({ code }) => code === 'MUTABLE_DRAFT_QUOTA_EXCEEDED')
    ?? failures.find(({ code, failureId }) => code || failureId)
    ?? failures[0]
    ?? null;
}

export interface AutosaveStatusProps {
  /** Compact variant for the narrow top bar on small viewports. */
  compact?: boolean;
}

export function AutosaveStatus({ compact = false }: AutosaveStatusProps) {
  const currentState = useDraftCoordinatorSelector(selectSaveState);
  const failure = useDraftCoordinatorSelector(selectSaveFailure);
  const message = failure?.message;
  const quotaExceeded = failure?.code === 'MUTABLE_DRAFT_QUOTA_EXCEEDED';
  const [failureOpen, setFailureOpen] = useState(false);
  const discardAndReload = useDraftDiscardAndReload();
  const savePendingChanges = useDraftSavePendingChanges();
  const [conflictOpen, setConflictOpen] = useState(false);
  const stateCopy = compact ? COMPACT_STATE_COPY : STATE_COPY;
  const blockedLabel = failure?.code === 'DRAFT_REVISION_CONFLICT'
    ? '版本冲突'
    : STATE_COPY.conflict;

  const requestSave = () => {
    void savePendingChanges().catch(() => undefined);
  };

  return (
    <>
      <div
        className={compact ? 'c-ed-save c-ed-save--compact' : 'c-ed-save'}
        data-state={currentState}
        role={currentState === 'conflict' || currentState === 'error' ? 'alert' : 'status'}
        aria-live="polite"
        title={currentState === 'conflict' ? blockedLabel : currentState === 'error' && message ? message : STATE_COPY[currentState]}
      >
        <span className="c-ed-save__dot" aria-hidden="true" />
        {currentState === 'dirty' ? (
          <button
            type="button"
            className="c-ed-save__action"
            aria-label="立即保存更改"
            onClick={requestSave}
          >
            {stateCopy.dirty}
          </button>
        ) : currentState === 'error' ? (
          <button
            type="button"
            className="c-ed-save__action"
            aria-label={quotaExceeded ? '保存受额度限制，查看处理方法' : STATE_COPY.error}
            onClick={quotaExceeded ? () => setFailureOpen(true) : requestSave}
          >
            {quotaExceeded ? '额度不足' : stateCopy.error}
          </button>
        ) : currentState === 'conflict' ? (
          <button
            type="button"
            className="c-ed-save__action"
            aria-label={blockedLabel}
            onClick={() => setConflictOpen(true)}
          >
            {blockedLabel}
          </button>
        ) : (
          <span className="c-ed-save__label">{stateCopy[currentState]}</span>
        )}
        {(currentState === 'error' && !quotaExceeded) || currentState === 'conflict' ? (
          <button
            type="button"
            className="c-ed-save__action"
            aria-label="查看保存失败详情"
            onClick={() => setFailureOpen(true)}
          >
            {compact ? '详情' : '查看失败详情'}
          </button>
        ) : null}
      </div>
      <WorkshopModal
        open={failureOpen && (currentState === 'error' || currentState === 'conflict')}
        onOpenChange={setFailureOpen}
      >
        <WorkshopModalContent>
          <WorkshopOverlayHeader>
            <WorkshopModalTitle>{currentState === 'conflict' ? '需要重新读取草稿' : quotaExceeded ? '未发布内容额度不足' : '保存未完成'}</WorkshopModalTitle>
            <WorkshopModalDescription>
              {message} {currentState === 'conflict'
                ? '请保留当前输入，确认后再重新读取草稿。'
                : '当前未保存的更改仍保留在此页面，请勿关闭页面。'}
            </WorkshopModalDescription>
          </WorkshopOverlayHeader>
          <WorkshopOverlayBody>
            <WorkshopFailureDetails failureId={failure?.failureId} code={failure?.code} operation={failure?.operation ?? 'draft_save'} />
          </WorkshopOverlayBody>
          <WorkshopOverlayFooter>
            <WorkshopModalClose asChild><Button variant="outline">{currentState === 'conflict' ? '返回草稿' : '继续编辑'}</Button></WorkshopModalClose>
            {currentState === 'error' ? (
              <Button type="button" onClick={() => { setFailureOpen(false); requestSave(); }}>
                {quotaExceeded ? '已释放额度，重新保存' : '重新保存'}
              </Button>
            ) : null}
          </WorkshopOverlayFooter>
        </WorkshopModalContent>
      </WorkshopModal>
      <ConfirmDialog
        open={conflictOpen}
        onOpenChange={setConflictOpen}
        title="需要重新读取草稿"
        description="重新载入将获取最新内容，当前未保存的更改会丢失。请先保留需要的输入。"
        confirmLabel="重新载入"
        destructive
        onConfirm={discardAndReload}
      />
    </>
  );
}
