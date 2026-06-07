export function LoadingState() {
  return <div className="state-view">正在读取人物数据...</div>;
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="state-view state-view-error">
      <p>{message}</p>
      <button type="button" onClick={onRetry}>
        重试
      </button>
    </div>
  );
}

export function EmptyState() {
  return <div className="state-view">未找到匹配的人物</div>;
}
