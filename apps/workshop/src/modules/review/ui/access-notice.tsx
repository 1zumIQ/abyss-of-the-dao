import { createDiscordAuthStartPath } from '@daoyuan/auth/contracts';

type ReviewAccessNoticeProps = Readonly<{
  kind: 'authentication' | 'forbidden';
  returnTo: string;
}>;

export function ReviewAccessNotice({ kind, returnTo }: ReviewAccessNoticeProps) {
  const loginHref = kind === 'authentication'
    ? createDiscordAuthStartPath({
        surface: 'prompt',
        mode: 'redirect',
        returnTo,
      })
    : null;
  return (
    <div className="l-container c-review-page">
      <div className="c-empty c-empty--full">
        <h1 className="c-empty__title">
          {kind === 'authentication' ? '登录后继续审核' : '当前账号没有审核权限'}
        </h1>
        <p className="c-empty__description">
          {kind === 'authentication'
            ? '审核工作台使用与 Wiki 相同的 Discord 主会话,并在每次读取与操作时重新校验权限。'
            : '社区 MOD 需要 moderator 或 admin;官方 DLC 仅限当前有效的 admin。'}
        </p>
        <div className="c-empty__action">
          {kind === 'authentication' ? (
            <a
              className="c-button c-button--outline c-button--lg"
              href={loginHref!}
            >
              使用 Discord 登录
            </a>
          ) : (
            <a className="c-button c-button--outline c-button--lg" href="/workshop">返回 Workshop</a>
          )}
        </div>
      </div>
    </div>
  );
}
