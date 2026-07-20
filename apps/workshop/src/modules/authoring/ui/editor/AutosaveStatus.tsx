'use client';

import { useState } from 'react';

import { ConfirmDialog } from '../components/confirm-dialog';
import {
  useDraftCoordinator,
  useDraftCoordinatorSnapshot,
  useDraftDiscardAndReload,
} from '../state';

const STATE_COPY = {
  clean: '已保存',
  dirty: '有未保存更改',
  saving: '正在保存…',
  reconciling: '正在确认更改…',
  conflict: '版本冲突',
  error: '保存失败，点击重试',
} as const;

type SaveState = keyof typeof STATE_COPY;

export interface AutosaveStatusProps {
  /** Compact variant for the narrow top bar on small viewports. */
  compact?: boolean;
}

export function AutosaveStatus({ compact = false }: AutosaveStatusProps) {
  const coordinator = useDraftCoordinator();
  const snapshot = useDraftCoordinatorSnapshot();
  const discardAndReload = useDraftDiscardAndReload();
  const [conflictOpen, setConflictOpen] = useState(false);
  const sectionStates = Object.values(snapshot.sections);
  const currentState: SaveState = snapshot.blocked
    ? 'conflict'
    : sectionStates.find(({ state }) => state === 'saving')?.state
      ?? sectionStates.find(({ state }) => state === 'reconciling')?.state
      ?? sectionStates.find(({ state }) => state === 'error')?.state
      ?? sectionStates.find(({ state }) => state === 'dirty')?.state
      ?? 'clean';
  const message = sectionStates.find(({ message }) => message)?.message;

  const retrySave = () => {
    for (const [sectionId, section] of Object.entries(snapshot.sections)) {
      if (section.state === 'error' || section.generation !== section.savedGeneration) {
        void coordinator.flush(sectionId).catch(() => undefined);
      }
    }
  };

  return (
    <>
      <div
        className={compact ? 'c-ed-save c-ed-save--compact' : 'c-ed-save'}
        data-state={currentState}
        role={snapshot.blocked || currentState === 'error' ? 'alert' : 'status'}
        aria-live="polite"
        title={currentState === 'error' && message ? message : undefined}
      >
        <span className="c-ed-save__dot" aria-hidden="true" />
        {currentState === 'error' ? (
          <button type="button" className="c-ed-save__action" onClick={retrySave}>
            {STATE_COPY.error}
          </button>
        ) : currentState === 'conflict' ? (
          <button
            type="button"
            className="c-ed-save__action"
            onClick={() => setConflictOpen(true)}
          >
            {STATE_COPY.conflict}
          </button>
        ) : (
          <span className="c-ed-save__label">{STATE_COPY[currentState]}</span>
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
