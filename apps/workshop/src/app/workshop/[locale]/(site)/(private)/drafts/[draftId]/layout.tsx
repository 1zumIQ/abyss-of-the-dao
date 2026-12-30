import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import {
  DraftEditorShell,
} from '@daoyuan/editor/authoring/ui/editor/DraftEditorShell';

import '@daoyuan/editor/authoring/ui/editor/editor.css';

import { assertWorkshopBrowserJsonSize } from '@daoyuan/workshop-client/server/browser-json';
import { readWorkshopEditorScriptAvailability } from '@/platform/access/editor-scripts';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import {
  loadEditorPageBundle,
} from '../../../../../_lib/authoring-editor-page';

export const dynamic = 'force-dynamic';

export default function DraftLayout({ children, params }: { children: ReactNode; params: Promise<{ draftId: string; locale: string }> }) {
  return runPromise(Effect.gen(function* () {
    const route = yield* portStep(() => params);
    const [bundle, scriptEditingEnabled] = yield* Effect.all([portStep(() => loadEditorPageBundle(route, 'shell')), portStep(() => readWorkshopEditorScriptAvailability())], { concurrency: 'unbounded' });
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
  }));
}
