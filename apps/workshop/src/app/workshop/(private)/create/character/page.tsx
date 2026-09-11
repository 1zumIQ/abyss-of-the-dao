import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { CharacterCreateForm } from '@/modules/authoring/ui/create/CharacterCreateForm';

import { loadAuthoringCreatePermissions } from '../../../_lib/authoring-create-page';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: '快速上传角色 · DaoYuan Workshop' };

export default async function CreateCharacterPage() {
  const permissions = await loadAuthoringCreatePermissions();
  if (!permissions.canCreateMod) notFound();
  return (
    <div className="c-create-page">
      <header className="c-page-head">
        <div className="c-page-head__copy">
          <h1 className="c-page-head__title">快速上传角色</h1>
          <p className="c-page-head__description">专注角色创作，填写必要内容即可发布单角色 MOD。</p>
        </div>
      </header>
      <CharacterCreateForm />
    </div>
  );
}
