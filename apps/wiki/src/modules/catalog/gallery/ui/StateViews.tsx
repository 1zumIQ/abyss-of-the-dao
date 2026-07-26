import { Button } from '@daoyuan/ui/button';
import { RotateCcw, SearchX } from 'lucide-react';

export function LoadingState() {
  return <div className="c-state-view">正在读取人物数据...</div>;
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="c-state-view c-state-view--error">
      <p>{message}</p>
      <Button type="button" onClick={onRetry}>
        重试
      </Button>
    </div>
  );
}

export function EmptyState({ onResetFilters }: { onResetFilters?: () => void }) {
  return (
    <section className="c-state-view c-state-view--empty" aria-labelledby="gallery-empty-title">
      <span className="c-state-view__icon" aria-hidden="true">
        <SearchX />
      </span>
      <div className="c-state-view__copy">
        <h2 id="gallery-empty-title">未找到匹配的人物</h2>
        <p>调整搜索或筛选条件后再试。</p>
      </div>
      {onResetFilters ? (
        <Button type="button" variant="outline" onClick={onResetFilters}>
          <RotateCcw data-icon="inline-start" />
          清除筛选条件
        </Button>
      ) : null}
    </section>
  );
}
