'use client';

import {
  RefreshActionButton,
} from '@/modules/shell/ui/RefreshActionButton';

export function ReviewInlineDataState({
  error,
  kind,
  onRetry,
}: Readonly<{
  error: unknown;
  kind: 'publication' | 'section';
  onRetry: () => void;
}>) {
  const failed = error !== undefined;
  const stateId = `review-${kind}-state-title`;
  const label = kind === 'section' ? '所选审核区段' : '发布状态';
  return (
    <section
      aria-busy={failed ? undefined : true}
      aria-labelledby={stateId}
      aria-live="polite"
      className="c-panel c-review-section"
    >
      <div className="c-panel__head c-review-section__head">
        <h2
          className="c-panel__title"
          id={stateId}
        >
          {failed ? `${label}暂时不可用` : `正在读取${label}…`}
        </h2>
      </div>
      <div className="c-panel__body c-review-section__body">
        <p className="c-review-message">
          {failed
            ? `未对提交或审核决定执行任何变更；可只重新读取${label}。`
            : kind === 'section'
              ? '审核决定表单会保持当前输入，正文读取完成后在此页更新。'
              : '审核详情会保持可用，发布状态读取完成后在此页更新。'}
        </p>
        {failed ? (
          <div className="c-review-actions">
            <RefreshActionButton
              label={`重新读取${label}`}
              onClick={onRetry}
            />
          </div>
        ) : null}
      </div>
    </section>
  );
}
