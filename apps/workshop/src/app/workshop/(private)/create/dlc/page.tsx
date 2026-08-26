import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import {
  PackageCreateForm,
} from '@/modules/authoring/ui/create/PackageCreateForm';

import { loadAuthoringCreatePermissions } from '../../../_lib/authoring-create-page';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: '创建官方 DLC · DaoYuan Workshop' };

export default async function CreateDlcPage() {
  const permissions = await loadAuthoringCreatePermissions();
  if (!permissions.canCreateDlc) notFound();
  return (
    <div className="c-create-page">
      <header className="c-page-head">
        <div className="c-page-head__copy">
          <h1 className="c-page-head__title">创建官方 DLC</h1>
          <p className="c-page-head__description">
            填写公开信息，创建后进入编辑器。作品ID创建后不可修改。
          </p>
        </div>
      </header>
      <PackageCreateForm type="dlc" />
    </div>
  );
}
