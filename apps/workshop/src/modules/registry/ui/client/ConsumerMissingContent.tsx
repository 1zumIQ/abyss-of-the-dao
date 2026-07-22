import Link from 'next/link';

export function ConsumerMissingContent({
  checking = false,
  unavailable = false,
}: Readonly<{
  checking?: boolean;
  unavailable?: boolean;
}>) {
  return (
    <div className="l-container c-empty c-pub-missing">
      <p className="c-empty__title">
        {unavailable ? '公开目录暂时无法加载' : '没有找到这个公开内容'}
      </p>
      <p className="c-empty__description">
        {unavailable
          ? '请刷新页面后重试。'
          : checking
          ? '正在查找这个内容。'
          : '它可能尚未发布、已经撤回，或链接不完整。'}
      </p>
      <Link className="c-button c-button--outline" href="/workshop">
        返回公开目录
      </Link>
    </div>
  );
}
