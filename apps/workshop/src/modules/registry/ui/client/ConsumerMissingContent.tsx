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
        {unavailable ? '本地目录暂不可用' : '没有找到这个公开内容'}
      </p>
      <p className="c-empty__description">
        {unavailable
          ? '为避免显示不一致的内容版本，当前页面已停止使用服务器回退内容。请刷新后重试。'
          : checking
          ? '正在检查当前标签页固定的本地目录快照。'
          : '它可能尚未发布、已经撤回，或链接不完整。'}
      </p>
      <Link className="c-button c-button--outline" href="/workshop">
        返回公开目录
      </Link>
    </div>
  );
}
