import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { PackageCreateForm } from '@/modules/authoring/ui';

import {
  loadAuthoringDashboard,
  loadAuthoringSessionPresence,
} from '../_lib/authoring-page';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: '创建 MOD · DaoYuan Workshop' };

export default async function CreateModPage() {
  const [dashboard, hasPrimarySession] = await Promise.all([
    loadAuthoringDashboard(),
    loadAuthoringSessionPresence(),
  ]);
  if (!(dashboard?.permissions.canCreateMod ?? hasPrimarySession)) notFound();
  return <div className="l-create-package"><header><p>新创作</p><h1>创建社区 MOD</h1><span>类型与发布者身份由服务端入口固定；这里只填写公开标题和不可变技术名称。</span></header><PackageCreateForm type="mod" /></div>;
}
