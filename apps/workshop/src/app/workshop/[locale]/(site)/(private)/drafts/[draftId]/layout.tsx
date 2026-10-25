import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import {
  DraftEditorShell,
} from '@/modules/authoring/ui/editor/DraftEditorShell';

import '@/modules/authoring/ui/editor/editor.css';

import { assertWorkshopBrowserJsonSize } from '@daoyuan/workshop-client/server/browser-json';
import {
  loadEditorPageBundle,
} from '../../../../../_lib/authoring-editor-page';

export const dynamic = 'force-dynamic';

export default async function DraftLayout({ children, params }: { children: ReactNode; params: Promise<{ draftId: string }> }) {
  const { draftId } = await params;
  const bundle = await loadEditorPageBundle(draftId, 'shell');
  if (!bundle) notFound();
  const { editor } = bundle;
  const props = assertWorkshopBrowserJsonSize({ editor });
  return <DraftEditorShell {...props} authoringMode={bundle.authoringMode}>{children}</DraftEditorShell>;
}
