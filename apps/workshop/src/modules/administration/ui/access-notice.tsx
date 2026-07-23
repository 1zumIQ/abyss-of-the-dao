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
        管理区和 Wiki 使用同一个 Discord 登录状态。每次查看或修改时，系统都会确认你仍有管理员权限。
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
