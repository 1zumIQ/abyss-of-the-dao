'use client';

import { useState } from 'react';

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
  conflict: '版本冲突',
  error: '保存失败，点击重试',
} as const;

const COMPACT_STATE_COPY = {
  clean: '已保存',
  dirty: '未保存',
  saving: '保存中…',
  reconciling: '确认中…',
  conflict: '版本冲突',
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

function selectSaveMessage(snapshot: DraftCoordinatorSnapshot): string | null {
  return Object.values(snapshot.sections).find(({ message }) => message)?.message
    ?? null;
}

export interface AutosaveStatusProps {
  /** Compact variant for the narrow top bar on small viewports. */
  compact?: boolean;
}

export function AutosaveStatus({ compact = false }: AutosaveStatusProps) {
  const currentState = useDraftCoordinatorSelector(selectSaveState);
  const message = useDraftCoordinatorSelector(selectSaveMessage);
  const discardAndReload = useDraftDiscardAndReload();
  const savePendingChanges = useDraftSavePendingChanges();
  const [conflictOpen, setConflictOpen] = useState(false);
  const stateCopy = compact ? COMPACT_STATE_COPY : STATE_COPY;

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
        title={currentState === 'error' && message ? message : STATE_COPY[currentState]}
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
            aria-label={STATE_COPY.error}
            onClick={requestSave}
          >
            {stateCopy.error}
          </button>
        ) : currentState === 'conflict' ? (
          <button
            type="button"
            className="c-ed-save__action"
            aria-label={STATE_COPY.conflict}
            onClick={() => setConflictOpen(true)}
          >
            {stateCopy.conflict}
          </button>
        ) : (
          <span className="c-ed-save__label">{stateCopy[currentState]}</span>
        )}
      </div>
      <ConfirmDialog
        open={conflictOpen}
        onOpenChange={setConflictOpen}
        title="版本冲突"
        description="这份草稿已在其他地方被修改。重新载入将获取最新内容，当前未保存的更改会丢失。"
        confirmLabel="重新载入"
        destructive
        onConfirm={discardAndReload}
      />
    </>
  );
}
