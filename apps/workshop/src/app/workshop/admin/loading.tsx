import { AdministrationPage } from '@/modules/administration/ui';

export default function WorkshopAdministrationLoading() {
  return (
    <AdministrationPage lead="正在读取当前权限与治理状态。" title="加载管理区">
      <p aria-live="polite">正在加载…</p>
    </AdministrationPage>
  );
}
