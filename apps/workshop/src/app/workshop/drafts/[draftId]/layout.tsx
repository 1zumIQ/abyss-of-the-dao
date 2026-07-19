import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { DraftEditorShell } from '@/modules/authoring/ui';

import {
  assertAuthoringBrowserProps,
  loadEditorShell,
  loadValidationFindings,
} from '../../_lib/authoring-page';

export const dynamic = 'force-dynamic';

export default async function DraftLayout({ children, params }: { children: ReactNode; params: Promise<{ draftId: string }> }) {
  const { draftId } = await params;
  const editor = await loadEditorShell(draftId);
  if (!editor) notFound();
  const findings = editor.validation?.status === 'completed'
    ? await loadValidationFindings(draftId)
    : null;
  const props = assertAuthoringBrowserProps({ editor, initialFindings: findings });
  return <DraftEditorShell {...props}>{children}</DraftEditorShell>;
}
