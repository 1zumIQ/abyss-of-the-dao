import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { PackageCreateForm } from '@/modules/authoring/ui';

import { loadAuthoringDashboard } from '../../_lib/authoring-page';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: '创建官方 DLC · DaoYuan Workshop' };

export default async function CreateDlcPage() {
  const dashboard = await loadAuthoringDashboard();
  if (!dashboard?.permissions.canCreateDlc) notFound();
  return <div className="l-create-package"><header><p>管理员创作</p><h1>创建官方 DLC</h1><span>DLC 不属于创建者个人；每次编辑都会重新检查当前 admin 权限。</span></header><PackageCreateForm type="dlc" /></div>;
}
