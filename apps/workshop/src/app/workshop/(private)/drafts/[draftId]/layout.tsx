import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import {
  DraftEditorShell,
} from '@/modules/authoring/ui/editor/DraftEditorShell';

import '@/modules/authoring/ui/editor/editor.css';

import {
  assertAuthoringBrowserProps,
  loadEditorPageBundle,
} from '../../../_lib/authoring-page';

export const dynamic = 'force-dynamic';

export default async function DraftLayout({ children, params }: { children: ReactNode; params: Promise<{ draftId: string }> }) {
  const { draftId } = await params;
  const bundle = await loadEditorPageBundle(draftId);
  if (!bundle) notFound();
  const { editor } = bundle;
  const props = assertAuthoringBrowserProps({ editor });
  return <DraftEditorShell {...props}>{children}</DraftEditorShell>;
}
