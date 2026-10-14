import { createRoot } from 'react-dom/client';
import { useState } from 'react';
// Real owning components, with synthetic local data and no remote writes.
/* eslint-disable daoyuan-boundaries/path-imports */
import { PackageCreateForm } from '../../apps/workshop/src/modules/authoring/ui/create/PackageCreateForm';
import { WorkshopHelpHint } from '../../apps/workshop/src/modules/shell/ui/WorkshopHelpHint';
import { CharacterCreateForm } from '../../apps/workshop/src/modules/authoring/ui/create/CharacterCreateForm';
import { PromptDialog } from '../../apps/workshop/src/modules/authoring/ui/components/confirm-dialog/PromptDialog';
import { WorkshopStaleData } from '../../apps/workshop/src/modules/shell/ui/WorkshopStaleData';
import { OpeningPresetsWorkspace } from '../../apps/workshop/src/modules/authoring/ui/editor/opening-presets/OpeningPresetsWorkspace';
import { DraftEditorProvider } from '../../apps/workshop/src/modules/authoring/ui/state';
import { Button } from '@daoyuan/ui/button';
import { Input } from '@daoyuan/ui/input';

const draftId = '019f7920-0000-7000-8000-000000000001';
const first = 'entry_019f7920-0000-7000-8000-000000000002';
const second = 'entry_019f7920-0000-7000-8000-000000000003';
const initial = { draftId, revision: 7, openingPresetOrder: [first, second], openingPresets: {
  [first]: { displayName: '青丘', scope: 'partial' as const, values: { protagonist: { name: '林青' } } },
  [second]: { displayName: '山门', scope: 'partial' as const, values: { protagonist: { name: '阿离' } } },
} };
function Fixture() {
  const [open, setOpen] = useState(true);
  const [stale, setStale] = useState(false);
  const [saved, setSaved] = useState(0);
  const kind = location.pathname.slice(1);
  return <main className="c-create-page" style={{ maxWidth: '58rem', marginInline: 'auto', padding: '1rem' }}>
    <h1>Stable layout feedback · {kind === 'package' ? "Work creation" : kind === 'long-help' ? 'Full help' : kind === 'character' ? "Character creation" : kind === 'dialog' ? 'Name input' : kind === 'stale' ? 'Asynchronous state' : 'Opening presets'}</h1>
    {kind === 'package' ? <PackageCreateForm type="mod" /> : kind === 'long-help' ? <WorkshopHelpHint label="Full help">{Array.from({ length: 80 }, (_, index) => <p key={index}>Paragraph {index + 1}: Complete help content tests reading and internal scrolling in a bounded viewport.</p>)}</WorkshopHelpHint> : kind === 'character' ? <CharacterCreateForm /> : kind === 'dialog' ? <PromptDialog open={open} onOpenChange={setOpen} title="Change name" description="Enter a character name and confirm." label="Name" onConfirm={() => setOpen(false)} validate={(value) => value === '林青' ? null : `Invalid name. Enter 林青. ${'Complete error details test mobile wrapping and accessible reading. '.repeat(4)}${'longtoken'.repeat(20)}`} /> : kind === 'stale' ? <>
      <Button onClick={() => setStale(!stale)}>Fail refresh</Button>
      <WorkshopStaleData active={stale} onRetry={() => setStale(false)}>
        <label htmlFor="retained-name">Name being edited</label>
        <Input id="retained-name" defaultValue="Unsaved name" />
        <Button onClick={() => setSaved(saved + 1)}>Save content</Button>
        <p role="status">Save count: {saved}</p>
      </WorkshopStaleData>
    </> : <DraftEditorProvider draftId={draftId} revision={7}>
      <OpeningPresetsWorkspace initial={initial} editable source={{ packageId: 'mod:pub_v1_00000000000000000000000000000000.openings', version: '1.0.0', displayName: '仙缘合集' }} selectedPresetId={first} />
    </DraftEditorProvider>}
  </main>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
