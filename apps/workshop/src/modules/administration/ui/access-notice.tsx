import { createDiscordAuthStartPath } from '@daoyuan/auth/contracts';
import { Button } from '@daoyuan/ui/button';

type AdministrationAccessNoticeProps = Readonly<{
  returnTo: string;
}>;

export function AdministrationAccessNotice({
  returnTo,
}: AdministrationAccessNoticeProps) {
  const loginHref = createDiscordAuthStartPath({
    surface: 'prompt',
    mode: 'redirect',
    returnTo,
  });
  return (
    <section className="c-empty c-empty--full">
      <h1 className="c-empty__title">登录后继续管理</h1>
      <p className="c-empty__description">
        管理区使用与 Wiki 相同的 Discord 主会话，并在每次读取和写入时重新校验当前管理员权限。
      </p>
      <div className="c-empty__action">
        <Button asChild size="lg">
          <a href={loginHref}>
            使用 Discord 登录
          </a>
        </Button>
      </div>
    </section>
  );
}
