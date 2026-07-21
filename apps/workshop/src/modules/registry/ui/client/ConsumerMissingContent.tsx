import Link from 'next/link';

export function ConsumerMissingContent({ checking = false }: Readonly<{
  checking?: boolean;
}>) {
  return (
    <div className="l-container c-empty c-pub-missing">
      <p className="c-empty__title">没有找到这个公开内容</p>
      <p className="c-empty__description">
        {checking
          ? '正在检查当前标签页固定的本地目录快照。'
          : '它可能尚未发布、已经撤回，或链接不完整。'}
      </p>
      <Link className="c-button c-button--outline" href="/workshop">
        返回公开目录
      </Link>
    </div>
  );
}
