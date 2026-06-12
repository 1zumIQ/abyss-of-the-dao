import { Button } from '@/components/ui/button';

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

export function EmptyState() {
  return <div className="c-state-view">未找到匹配的人物</div>;
}
