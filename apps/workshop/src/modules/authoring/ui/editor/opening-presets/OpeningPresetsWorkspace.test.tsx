/** @vitest-environment jsdom */

import { LocaleProvider, useLocale } from '@daoyuan/i18n/react';

import { openingPresetContentSchema, type OpeningPresetContent } from '@daoyuan/catalog/opening/contracts';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopAuthoringOpeningPresetsReadModelV1 } from '@/modules/authoring/domain/editor-read-model';

import { getOpeningPresets } from '../../api/opening-presets';
import { DraftEditorProvider } from '../../state';
import { AutosaveStatus } from '../AutosaveStatus';
import { OpeningPresetsWorkspace } from './OpeningPresetsWorkspace';
import { messages } from '../messages';

function LocaleControls() {
  const { setLocale } = useLocale();
  return <><button type="button" onClick={() => setLocale('zh')}>Use Chinese</button><button type="button" onClick={() => setLocale('en')}>Use English</button></>;
}

const draftId = '019f7920-0000-7000-8000-000000000001';
const firstId = 'entry_019f7920-0000-7000-8000-000000000002';
const secondId = 'entry_019f7920-0000-7000-8000-000000000003';
const source = { packageId: 'mod:pub_v1_00000000000000000000000000000000.openings', version: '1.0.0', displayName: '仙缘合集' };
const empty: WorkshopAuthoringOpeningPresetsReadModelV1 = { draftId, revision: 7, openingPresets: {}, openingPresetOrder: [] };

let persisted: WorkshopAuthoringOpeningPresetsReadModelV1;
let writes: Array<{ schemaVersion: number; data: { expectedRevision: number; openingPresets: Record<string, OpeningPresetContent>; openingPresetOrder: string[] } }>;
let rejectSave = false;

function renderWorkspace(initial = empty, editable = true) {
  return render(
    <DraftEditorProvider draftId={draftId} revision={initial.revision}>
      <AutosaveStatus />
      <OpeningPresetsWorkspace initial={initial} editable={editable} source={source} />
    </DraftEditorProvider>,
  );
}

async function save() {
  fireEvent.click(screen.getByRole('button', { name: "Save changes now" }));
  await waitFor(() => expect(screen.getByText("Saved")).toBeTruthy());
}

function expand(label: string) {
  fireEvent.click(screen.getByText(label, { exact: false }));
}

describe('OpeningPresetsWorkspace', () => {
  beforeEach(() => {
    persisted = structuredClone(empty);
    writes = [];
    rejectSave = false;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (!url.endsWith('/opening-presets')) throw new Error(`Unexpected request: ${url}`);
      if (init?.method === 'PUT') {
        const command = JSON.parse(String(init.body));
        if (rejectSave) return Response.json({ schemaVersion: 1, data: { code: 'DRAFT_REVISION_CONFLICT', message: '草稿已更新' } }, { status: 409 });
        writes.push(command);
        persisted = { draftId, revision: persisted.revision + 1, openingPresets: command.data.openingPresets, openingPresetOrder: command.data.openingPresetOrder };
        return Response.json({ schemaVersion: 1, data: { draftId, revision: persisted.revision, changed: true, payloadBytes: 100 } });
      }
      return Response.json({ schemaVersion: 1, data: persisted });
    }));
  });

  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('switches between English and Chinese without changing user content', () => {
    render(<LocaleProvider>
      <LocaleControls />
      <DraftEditorProvider draftId={draftId} revision={empty.revision}>
        <OpeningPresetsWorkspace initial={empty} editable source={source} />
      </DraftEditorProvider>
    </LocaleProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Create complete opening' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Preset name' }), { target: { value: '青丘故事' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: '林青' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use Chinese' }));
    try {
      expect(screen.getByRole('textbox', { name: messages.zh.presetName })).toHaveValue('青丘故事');
      expect(screen.getByRole('button', { name: messages.zh['openingpresetsworkspace.createCompleteOpening'] })).toBeEnabled();
      expect(screen.queryByRole('button', { name: 'Create complete opening' })).not.toBeInTheDocument();
    } finally {
      fireEvent.click(screen.getByRole('button', { name: 'Use English' }));
    }
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('林青');
    expect(writes).toHaveLength(0);
  });

  it('creates a pure preset draft, autosaves its current command and reloads the edited profile', async () => {
    vi.useFakeTimers();
    const mounted = renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: "Create complete opening" }));
    fireEvent.change(screen.getByRole('textbox', { name: "Preset name" }), { target: { value: '山门初遇' } });
    fireEvent.change(screen.getByRole('textbox', { name: "Name" }), { target: { value: '林青' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });

    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ schemaVersion: 2, data: { expectedRevision: 7 } });
    const entryId = persisted.openingPresetOrder[0]!;
    expect(persisted.openingPresets[entryId]).toMatchObject({ displayName: '山门初遇', scope: 'complete', values: { mode: 'simple', protagonist: { name: '林青' } } });
    expect(Object.keys(persisted.openingPresets)).toEqual(persisted.openingPresetOrder);
    mounted.unmount();
    vi.useRealTimers();
    const reloaded = await getOpeningPresets(draftId);
    renderWorkspace(reloaded);
    expect(screen.getByRole('textbox', { name: "Name" })).toHaveValue('林青');
    expect(within(screen.getByRole('region', { name: "Loaded result" })).getByText('林青')).toBeTruthy();
  });

  it('preserves omitted fields separately from explicit empty text', async () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: "Create partial combination" }));
    const profile = within(screen.getByRole('group', { name: "Character details" }));
    fireEvent.click(profile.getByRole('checkbox', { name: "Includes Race" }));
    fireEvent.change(profile.getByRole('textbox', { name: "Race" }), { target: { value: '狐族' } });
    fireEvent.click(profile.getByRole('checkbox', { name: "Includes Race" }));
    fireEvent.click(profile.getByRole('checkbox', { name: "Includes Gender" }));
    fireEvent.click(profile.getByRole('checkbox', { name: "Includes Identity" }));
    fireEvent.change(profile.getByRole('textbox', { name: "Identity" }), { target: { value: '山门散修' } });
    await save();
    const preset = persisted.openingPresets[persisted.openingPresetOrder[0]!]!;
    expect(preset.values.protagonist).toEqual({ gender: '', identity: '山门散修' });
    expect(preset.values).not.toHaveProperty('mode');
    expect(profile.getByRole('textbox', { name: "Race" })).toBeDisabled();
  });

  it('edits complete business items and opening text without executing markup', async () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: "Create complete opening" }));
    expand("Techniques and fortunes");
    fireEvent.click(screen.getByRole('button', { name: "Add technique" }));
    fireEvent.change(screen.getByRole('textbox', { name: "Technique 1 name" }), { target: { value: '归元诀' } });
    fireEvent.click(screen.getByRole('checkbox', { name: "Includes Technique 1 proficiency" }));
    fireEvent.click(screen.getByRole('button', { name: "Add fortune" }));
    fireEvent.change(screen.getByRole('textbox', { name: "Fortune 1 name" }), { target: { value: '天生剑骨' } });
    expand("Traveling companions");
    fireEvent.click(screen.getByRole('button', { name: "Add Dao companion" }));
    const companion = screen.getByRole('region', { name: "Dao companion 1" });
    fireEvent.change(within(companion).getByRole('textbox', { name: "Name" }), { target: { value: '阿离' } });
    fireEvent.change(within(companion).getByRole('textbox', { name: "Clothing" }), { target: { value: '青衫' } });
    expand("Scenario and opening");
    fireEvent.click(screen.getByRole('checkbox', { name: "Includes Opening" }));
    fireEvent.change(screen.getByRole('textbox', { name: "Scenario description" }), { target: { value: '<script>danger()</script> 你来到山门前。' } });
    expect(within(screen.getByRole('region', { name: "Loaded result" })).getByText(/<script>danger/u)).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: "Opening method" }), { target: { value: 'fixed' } });
    expect(screen.getByText(/fixed opening must use plain text/ui)).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: "Opening content" }), { target: { value: '**暮色渐深**，你来到山门前。' } });
    await save();

    const preset = persisted.openingPresets[persisted.openingPresetOrder[0]!]!;
    expect(preset.values.protagonist?.techniques).toEqual([{ name: '归元诀', description: '', proficiency: 0 }]);
    expect(preset.values.protagonist?.fortunes).toEqual([{ name: '天生剑骨', description: '' }]);
    expect(preset.values.companions).toEqual([{ name: '阿离', clothing: '青衫' }]);
    expect(preset.values.opening).toEqual({ kind: 'fixed', text: '**暮色渐深**，你来到山门前。' });
    expect(within(screen.getByRole('region', { name: "Loaded result" })).getByText(/\*\*暮色渐深\*\*/u)).toBeTruthy();
  });

  it('copies an independent preset and saves ordering and deletion together', async () => {
    const originalName = '青'.repeat(94) + '🌙边界名字';
    const initial = { ...empty, openingPresetOrder: [firstId, secondId], openingPresets: {
      [firstId]: { displayName: originalName, scope: 'complete', values: { mode: 'simple', protagonist: { name: '林青' } } },
      [secondId]: { displayName: '山门', scope: 'partial', values: { protagonist: { race: '狐族' } } },
    } } satisfies WorkshopAuthoringOpeningPresetsReadModelV1;
    persisted = structuredClone(initial);
    renderWorkspace(initial);
    fireEvent.click(screen.getByRole('button', { name: "Copy preset" }));
    const copiedName = (screen.getByRole('textbox', { name: 'Preset name' }) as HTMLInputElement).value;
    expect(new TextDecoder().decode(new TextEncoder().encode(copiedName))).toBe(copiedName);
    fireEvent.change(screen.getByRole('textbox', { name: "Name" }), { target: { value: '林白' } });
    fireEvent.click(screen.getByRole('button', { name: `Move preset ${copiedName} down` }));
    expect(screen.getByRole('status', { name: "Opening preset actions" })).toHaveTextContent("Completed");
    expect(screen.getByRole('button', { name: "View Opening preset actions feedback" })).toBeEnabled();
    await save();
    const copiedId = persisted.openingPresetOrder[2]!;
    expect(persisted.openingPresetOrder).toEqual([firstId, secondId, copiedId]);
    expect(persisted.openingPresets[firstId]?.values.protagonist?.name).toBe('林青');
    expect(persisted.openingPresets[firstId]?.displayName).toBe(originalName);
    expect(openingPresetContentSchema.safeParse(persisted.openingPresets[copiedId]).success).toBe(true);
    expect(persisted.openingPresets[copiedId]?.values.protagonist?.name).toBe('林白');

    fireEvent.click(screen.getByRole('button', { name: "Delete preset" }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: "Delete preset" }));
    await save();
    expect(persisted.openingPresetOrder).toEqual([firstId, secondId]);
    expect(persisted.openingPresets).not.toHaveProperty(copiedId);
  });

  it('retains local edits when saving encounters a revision conflict', async () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: "Create complete opening" }));
    fireEvent.change(screen.getByRole('textbox', { name: "Name" }), { target: { value: '尚未提交的人物' } });
    rejectSave = true;
    fireEvent.click(screen.getByRole('button', { name: "Save changes now" }));
    fireEvent.click(await screen.findByRole('button', { name: "View Opening preset actions error" }));
    expect(await screen.findByRole('dialog', { name: "Opening preset actions error" })).toHaveTextContent(/The draft was updated on another page/ui);
    expect(screen.getByRole('textbox', { name: "Name" })).toHaveValue('尚未提交的人物');
    expect(persisted.openingPresetOrder).toEqual([]);
  });

  it('keeps a frozen preset inspectable while disabling mutations', () => {
    const initial = { ...empty, openingPresetOrder: [firstId], openingPresets: { [firstId]: { displayName: '青丘', scope: 'complete', values: { mode: 'simple', protagonist: { name: '林青' } } } } } satisfies WorkshopAuthoringOpeningPresetsReadModelV1;
    renderWorkspace(initial, false);
    expect(screen.getByRole('textbox', { name: "Name" })).toBeDisabled();
    expect(screen.getByRole('button', { name: "Copy preset" })).toBeDisabled();
    expect(screen.getByRole('button', { name: "Create complete opening" })).toBeDisabled();
    expect(screen.getByRole('button', { name: /青丘.*Complete opening/i })).toBeEnabled();
    expect(within(screen.getByRole('region', { name: "Loaded result" })).getByText('林青')).toBeTruthy();
  });
});
