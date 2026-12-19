import { createRoot } from 'react-dom/client';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { createFixtureAppRouter } from '@daoyuan/config/testing/fixture-app-router';
import { useState } from 'react';
// Real owning components, with synthetic local data and no remote writes.
import { PackageCreateForm } from '@daoyuan/editor/authoring/ui/create/PackageCreateForm';
import { CharacterCreateForm } from '@daoyuan/editor/authoring/ui/create/CharacterCreateForm';
import { PromptDialog } from '@daoyuan/editor/authoring/ui/components/PromptDialog';
import { OpeningPresetsWorkspace } from '@daoyuan/editor/authoring/ui/editor/opening-presets/OpeningPresetsWorkspace';
import { DraftEditorProvider } from '@daoyuan/editor/authoring/ui/state/draft-editor-provider';
import { TooltipProvider } from '@daoyuan/ui/tooltip';

const draftId = '019f7920-0000-7000-8000-000000000001';
const first = 'entry_019f7920-0000-7000-8000-000000000002';
const second = 'entry_019f7920-0000-7000-8000-000000000003';
const initial = { draftId, revision: 7, openingPresetOrder: [first, second], openingPresets: {
  [first]: { displayName: '青丘', scope: 'partial' as const, values: { protagonist: { name: '林青' } } },
  [second]: { displayName: '山门', scope: 'partial' as const, values: { protagonist: { name: '阿离' } } },
} };
function Fixture() {
  const [open, setOpen] = useState(true);
  const kind = location.pathname.slice(1);
  return <main className="c-create-page" style={{ maxWidth: '58rem', marginInline: 'auto', padding: '1rem' }}>
    <h1>Stable layout feedback · {kind === 'package' ? "Work creation" : kind === 'character' ? "Character creation" : kind === 'dialog' ? 'Name input' : 'Opening presets'}</h1>
    {kind === 'package' ? <PackageCreateForm type="mod" /> : kind === 'character' ? <CharacterCreateForm /> : kind === 'dialog' ? <PromptDialog open={open} onOpenChange={setOpen} title="Change name" description="Enter a character name and confirm." label="Name" onConfirm={() => setOpen(false)} validate={(value) => value === '林青' ? null : `Invalid name. Enter 林青. ${'Complete error details test mobile wrapping and accessible reading. '.repeat(4)}${'longtoken'.repeat(20)}`} /> : <DraftEditorProvider draftId={draftId} revision={7}><TooltipProvider delayDuration={400}>
      <OpeningPresetsWorkspace initial={initial} editable source={{ packageId: 'mod:pub_v1_00000000000000000000000000000000.openings', version: '1.0.0', displayName: '仙缘合集' }} selectedPresetId={first} />
    </TooltipProvider></DraftEditorProvider>}
  </main>;
}
createRoot(document.getElementById('root')!).render(
  <AppRouterContext.Provider value={createFixtureAppRouter('stable-feedback-fixture')}><Fixture /></AppRouterContext.Provider>,
);
