import { Button } from '@daoyuan/ui/button';
import { RotateCcw, SearchX } from 'lucide-react';

type GallerySearchDataStateProps = { state: 'loading' } | {
  state: 'error';
  recoverable: boolean;
  onRetry: () => void;
};

export function GallerySearchDataState(
  props: GallerySearchDataStateProps,
) {
  const isError = props.state === 'error';
  const titleId = isError
    ? 'gallery-search-error-title'
    : 'gallery-search-loading-title';

  return (
    <section
      className={`c-state-view${isError ? ' c-state-view--error' : ''}`}
      role={isError ? 'alert' : 'status'}
      aria-live="polite"
      aria-labelledby={titleId}
    >
      <div className="c-state-view__copy">
        <h2 id={titleId}>
          {isError ? '人物全文搜索暂不可用' : '正在加载人物全文索引'}
        </h2>
        <p>
          {isError
            ? props.recoverable
              ? '人物筛选仍可调整，请重新加载搜索数据。'
              : '搜索数据与当前页面不一致，请刷新页面后再试。'
            : '人物卡片已经可用，搜索结果会在索引加载完成后一次显示。'}
        </p>
      </div>
      {props.state === 'error' && props.recoverable ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={props.onRetry}
        >
          重新加载
        </Button>
      ) : null}
    </section>
  );
}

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
