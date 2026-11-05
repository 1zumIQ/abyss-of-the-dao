import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import {
  DraftEditorShell,
} from '@daoyuan/editor/authoring/ui/editor/DraftEditorShell';

import '@daoyuan/editor/authoring/ui/editor/editor.css';

import { assertWorkshopBrowserJsonSize } from '@daoyuan/workshop-client/server/browser-json';
import { readWorkshopEditorScriptAvailability } from '@/platform/access/editor-scripts';
import {
  loadEditorPageBundle,
} from '../../../../../_lib/authoring-editor-page';

export const dynamic = 'force-dynamic';

export default async function DraftLayout({ children, params }: { children: ReactNode; params: Promise<{ draftId: string }> }) {
  const { draftId } = await params;
  const [bundle, scriptEditingEnabled] = await Promise.all([
    loadEditorPageBundle(draftId, 'shell'),
    readWorkshopEditorScriptAvailability(),
  ]);
  if (!bundle) notFound();
  const { editor } = bundle;
  const props = assertWorkshopBrowserJsonSize({ editor });
  return (
    <DraftEditorShell
      {...props}
      authoringMode={bundle.authoringMode}
      canManageRelations={bundle.canManageRelations}
      scriptEditingEnabled={scriptEditingEnabled}
    >
      {children}
    </DraftEditorShell>
  );
}
