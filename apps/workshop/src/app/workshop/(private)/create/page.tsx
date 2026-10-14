
import { LocalizedMessage } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import {
  PackageCreateForm,
} from '@/modules/authoring/ui/create/PackageCreateForm';

import {
  loadAuthoringCreatePermissions,
} from '../../_lib/authoring-create-page';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: "Create MOD · DaoYuan Workshop" };

export default async function CreateModPage() {
  const permissions = await loadAuthoringCreatePermissions();
  if (!permissions.canCreateMod) notFound();
  return (
    <div className="c-create-page">
      <header className="c-page-head">
        <div className="c-page-head__copy">
          <h1 className="c-page-head__title"><LocalizedMessage messages={messages} messageKey="createMod" /></h1>
          <p className="c-page-head__description">
            <LocalizedMessage messages={messages} messageKey="enterPublicInformationToCreateAWorkAndOpen" /></p>
        </div>
      </header>
      <PackageCreateForm type="mod" />
    </div>
  );
}
