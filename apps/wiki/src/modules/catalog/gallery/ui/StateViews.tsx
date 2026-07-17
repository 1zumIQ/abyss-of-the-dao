import { Button } from '@daoyuan/ui/button';
import { RotateCcw } from 'lucide-react';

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
    <div className="c-state-view">
      <p>未找到匹配的人物</p>
      {onResetFilters ? (
        <Button type="button" variant="outline" onClick={onResetFilters}>
          <RotateCcw data-icon="inline-start" />
          清除筛选条件
        </Button>
      ) : null}
    </div>
  );
}
