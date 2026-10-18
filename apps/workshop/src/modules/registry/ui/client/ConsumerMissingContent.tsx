'use client';

import Link from 'next/link';

type ConsumerMissingContentProps = Readonly<{
  checking?: boolean;
}> & (
  | Readonly<{
    unavailable: boolean;
    onRetry(): void | Promise<void>;
  }>
  | Readonly<{
    unavailable?: false;
    onRetry?: never;
  }>
);

export function ConsumerMissingContent(props: ConsumerMissingContentProps) {
  const checking = props.checking ?? false;
  if (checking) {
    return (
      <section
        className="l-container c-empty c-pub-missing"
        role="status"
        aria-atomic="true"
        aria-live="polite"
      >
        <h1 className="c-empty__title">正在查找公开内容</h1>
        <p className="c-empty__description">正在查找这个内容。</p>
      </section>
    );
  }

  const unavailable = props.unavailable ?? false;
  return (
    <section
      className="l-container c-empty c-pub-missing"
      role={unavailable ? 'alert' : undefined}
      aria-atomic={unavailable ? 'true' : undefined}
    >
      <h1 className="c-empty__title">
        {unavailable ? '公开目录暂时无法加载' : '没有找到这个公开内容'}
      </h1>
      <p className="c-empty__description">
        {unavailable
          ? '可以直接重试，无需刷新页面。'
          : '它可能尚未发布、已经撤回，或链接不完整。'}
      </p>
      <div className="c-empty__action">
        {props.unavailable ? (
          <button
            className="c-button"
            type="button"
            onClick={() => void props.onRetry()}
          >
            重新加载公开目录
          </button>
        ) : null}
        <Link className="c-button c-button--outline" href="/workshop">
          返回公开目录
        </Link>
      </div>
    </section>
  );
}
