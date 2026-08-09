import { Button } from '@daoyuan/ui/button';
import Link from 'next/link';

import { WorkshopLoginAction } from '@/modules/shell/ui';

type AdministrationAccessNoticeProps = Readonly<{
  returnTo: string;
}>;

export function AdministrationAccessNotice({
  returnTo,
}: AdministrationAccessNoticeProps) {
  return (
    <section className="c-empty c-empty--full">
      <h1 className="c-empty__title">登录后继续管理</h1>
      <p className="c-empty__description">
        管理区和 Wiki 使用同一个 Discord 登录状态。每次查看或修改时，系统都会确认你仍有管理员权限。
      </p>
      <div className="c-empty__action">
        <WorkshopLoginAction
          className="c-button c-button--lg"
          returnTo={returnTo}
        />
      </div>
    </section>
  );
}

export function AdministrationForbiddenNotice() {
  return (
    <section className="c-empty c-empty--full">
      <h1 className="c-empty__title">当前账号没有管理权限</h1>
      <p className="c-empty__description">
        管理中心仅对已授予管理员权限的账号开放。你仍可以继续创作，或浏览公开目录。
      </p>
      <div className="c-empty__action">
        <Button asChild>
          <Link href="/workshop/dashboard">返回创作中心</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/workshop">返回公开目录</Link>
        </Button>
      </div>
    </section>
  );
}
