'use client';

import { Button } from '@daoyuan/ui/button';

import { useDraftCoordinatorSnapshot } from '../state';

const STATE_COPY = {
  clean: '已保存',
  dirty: '等待保存',
  saving: '正在保存',
  reconciling: '正在确认',
  conflict: '版本冲突',
  error: '保存失败',
} as const;

export function AutosaveStatus() {
  const snapshot = useDraftCoordinatorSnapshot();
  const sectionStates = Object.values(snapshot.sections);
  const currentState = snapshot.blocked
    ? 'conflict'
    : sectionStates.find(({ state }) => state === 'saving')?.state
      ?? sectionStates.find(({ state }) => state === 'reconciling')?.state
      ?? sectionStates.find(({ state }) => state === 'error')?.state
      ?? sectionStates.find(({ state }) => state === 'dirty')?.state
      ?? 'clean';
  const message = sectionStates.find(({ message }) => message)?.message;

  return (
    <div
      className={`c-editor-save c-editor-save--${currentState}`}
      role={snapshot.blocked || currentState === 'error' ? 'alert' : 'status'}
      aria-live="polite"
    >
      <span className="c-editor-save__indicator" aria-hidden="true" />
      <div>
        <strong>{STATE_COPY[currentState]}</strong>
        <span>revision {snapshot.revision}</span>
      </div>
      {message ? <p>{message}</p> : null}
      {snapshot.blocked ? (
        <Button type="button" size="sm" variant="outline" onClick={() => window.location.reload()}>
          重新载入服务器版本
        </Button>
      ) : null}
    </div>
  );
}
