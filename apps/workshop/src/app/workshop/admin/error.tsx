'use client';

import { Button } from '@daoyuan/ui/button';

import { AdministrationPage } from '@/modules/administration/ui';

export default function WorkshopAdministrationError({
  reset,
}: Readonly<{ error: Error & { digest?: string }; reset: () => void }>) {
  return (
    <AdministrationPage
      lead="管理数据暂时不可用；没有向浏览器返回数据库、身份或配置细节。"
      title="管理区暂时不可用"
    >
      <Button onClick={reset} type="button" variant="outline">重新读取</Button>
    </AdministrationPage>
  );
}
