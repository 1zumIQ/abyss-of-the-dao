import { Button } from '@daoyuan/ui/button';
import { CircleAlert, LoaderCircle, RotateCcw, SearchX } from 'lucide-react';
import { CatalogResultsState } from '@/shared/ui';

type GalleryResultsStateProps =
  | { state: 'loading' }
  | {
      state: 'error';
      recoverable: boolean;
      onRetry: () => void;
      onReload: () => void;
    }
  | {
      state: 'empty';
      onResetFilters?: () => void;
    };

export function GalleryResultsState(props: GalleryResultsStateProps) {
  const isError = props.state === 'error';
  const isLoading = props.state === 'loading';
  const titleId = isLoading
    ? 'gallery-search-loading-title'
    : isError
      ? 'gallery-search-error-title'
      : 'gallery-empty-title';
  const title = isLoading
    ? '正在加载人物全文索引'
    : isError
      ? '人物全文搜索暂不可用'
      : '未找到匹配的人物';
  const description = isLoading
    ? '人物卡片已经可用，搜索结果会在索引加载完成后一次显示。'
    : isError
      ? props.recoverable
        ? '人物筛选仍可调整，请重新加载搜索数据。'
        : '搜索数据与当前页面不一致，请刷新页面后再试。'
      : '调整搜索或筛选条件后再试。';
  const icon = isLoading
    ? <LoaderCircle />
    : isError
      ? <CircleAlert />
      : <SearchX />;
  const action = isError ? (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={props.recoverable ? props.onRetry : props.onReload}
    >
      {props.recoverable ? '重新加载' : '刷新页面'}
    </Button>
  ) : props.state === 'empty' && props.onResetFilters ? (
    <Button type="button" variant="outline" onClick={props.onResetFilters}>
      <RotateCcw data-icon="inline-start" />
      清除筛选条件
    </Button>
  ) : null;

  return (
    <CatalogResultsState
      as="section"
      className={[
        'c-state-view c-state-view--empty',
        isLoading ? 'c-state-view--loading' : '',
        isError ? 'c-state-view--error' : '',
      ].filter(Boolean).join(' ')}
      role={isError ? 'alert' : 'status'}
      ariaLive="polite"
      titleId={titleId}
      title={title}
      description={description}
      icon={icon}
      action={action}
    />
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
