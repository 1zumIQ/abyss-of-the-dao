'use client';

import { Button } from '@daoyuan/ui/button';

export default function WorkshopAdministrationError({
  reset,
}: Readonly<{ error: Error & { digest?: string }; reset: () => void }>) {
  return (
    <section className="c-empty c-empty--full">
      <h1 className="c-empty__title">管理区暂时不可用</h1>
      <p className="c-empty__description">
        管理数据暂时不可用；没有向浏览器返回数据库、身份或配置细节。
      </p>
      <div className="c-empty__action">
        <Button onClick={reset} type="button" variant="outline">重新读取</Button>
      </div>
    </section>
  );
}
