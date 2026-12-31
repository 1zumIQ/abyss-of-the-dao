/** @vitest-environment jsdom */

import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';
import { TooltipProvider } from '@daoyuan/ui/tooltip';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider, useLocale } from '@daoyuan/i18n/react';
import { openingValueLabel } from '@daoyuan/release-presentation/domain/opening-preset-fields';

import { openingPresetContentSchema, type OpeningPresetContent } from '@daoyuan/domain/opening/contracts';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopAuthoringOpeningPresetsReadModelV1 } from '@daoyuan/editor/authoring/domain';

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import { getOpeningPresets } from '../../api/opening-presets';
import { messages as authoringMessages } from '../../messages';
import { DraftEditorProvider, WORKSHOP_AUTOSAVE_DEBOUNCE_MS } from '../../state';
import { AutosaveStatus } from '../AutosaveStatus';
import { OpeningPresetsWorkspace } from './OpeningPresetsWorkspace';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => (
  translate(messages, 'en', key, parameters)
);
const field = (key: string) => openingValueLabel(key, 'en');
const includes = (label: string) => t('openinglistpresence.includes', { value1: label });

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

const clock = installEffectTestClock();

function renderWorkspace(initial = empty, editable = true) {
  return render(
    <clock.Provider>
      <DraftEditorProvider draftId={draftId} revision={initial.revision}>
        <AutosaveStatus />
        <TooltipProvider>
          <OpeningPresetsWorkspace initial={initial} editable={editable} source={source} />
        </TooltipProvider>
      </DraftEditorProvider>
    </clock.Provider>,
  );
}

async function waitForSaved() {
  await waitFor(() => expect(screen.getByText(t('compactStateCopy.saved'))).toBeInTheDocument());
}

async function save() {
  fireEvent.click(screen.getByRole('button', { name: t('autosavestatus.saveChangesNow') }));
  await waitForSaved();
}

/** Radix menus open on a primary pointer press. */
function openMenu(name: string) {
  fireEvent.pointerDown(screen.getByRole('button', { name }), { button: 0, ctrlKey: false });
  return screen.getByRole('menu');
}

function create(scope: 'complete' | 'partial') {
  const menu = openMenu(t('presetlist.new'));
  fireEvent.click(within(menu).getByRole('menuitem', { name: new RegExp(t(scope === 'complete' ? 'presetlist.newComplete' : 'presetlist.newPartial')) }));
}

/** The preset editor, as opposed to the aside that mirrors its sections. */
function editor() {
  return within(screen.getByRole('article'));
}

function character() {
  return within(editor().getByRole('region', { name: t('characterDetails') }));
}

function textbox(name: string) {
  return editor().getByRole('textbox', { name });
}

function loadedResult() {
  return screen.getByRole('region', { name: t('openingpresetpreview.loadedResult') });
}

function feedback() {
  return screen.getByRole('status', { name: t('openingpresetsworkspace.openingPresetActions') });
}

function savedPreset(index = 0) {
  return persisted.openingPresets[persisted.openingPresetOrder[index]!]!;
}

describe('OpeningPresetsWorkspace', () => {
  beforeEach(() => {
    // Tooltips measure their trigger once keyboard focus opens them.
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    persisted = structuredClone(empty);
    writes = [];
    rejectSave = false;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/entries')) {
        return Response.json({ schemaVersion: 3, data: { draftId, revision: persisted.revision, contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, entries: [
          { entryId: 'entry_019f7920-0000-7000-8000-000000000021', type: 'character', operation: 'add', localId: 1, label: '苏晚晴', order: 0 },
          { entryId: 'entry_019f7920-0000-7000-8000-000000000022', type: 'worldbook', operation: 'add', localId: 2, label: '青云宗', order: 1 },
        ] } });
      }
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

  afterEach(() => { vi.unstubAllGlobals(); });

  it('switches between English and Chinese without changing user content', () => {
    render(<LocaleProvider>
      <LocaleControls />
      <clock.Provider>
        <DraftEditorProvider draftId={draftId} revision={empty.revision}>
          <TooltipProvider>
            <OpeningPresetsWorkspace initial={empty} editable source={source} />
          </TooltipProvider>
        </DraftEditorProvider>
      </clock.Provider>
    </LocaleProvider>);
    create('complete');
    fireEvent.change(textbox(t('presetName')), { target: { value: '青丘故事' } });
    fireEvent.change(textbox(field('name')), { target: { value: '林青' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use Chinese' }));
    try {
      expect(textbox(translate(messages, 'zh', 'presetName'))).toHaveValue('青丘故事');
      expect(screen.getByRole('button', { name: translate(messages, 'zh', 'presetlist.new') })).toBeEnabled();
    } finally {
      fireEvent.click(screen.getByRole('button', { name: 'Use English' }));
    }
    expect(textbox(field('name'))).toHaveValue('林青');
    expect(writes).toHaveLength(0);
  });

  describe('a new complete opening', () => {
    async function createAndAutosave() {
      const mounted = renderWorkspace();
      create('complete');
      fireEvent.change(textbox(t('presetName')), { target: { value: '山门初遇' } });
      fireEvent.change(textbox(field('name')), { target: { value: '林青' } });
      await clock.advance(WORKSHOP_AUTOSAVE_DEBOUNCE_MS);
      await waitForSaved();
      return mounted;
    }

    it('autosaves as one write at the current revision', async () => {
      await createAndAutosave();

      expect(writes).toHaveLength(1);
      expect(writes[0]).toMatchObject({ schemaVersion: 2, data: { expectedRevision: 7 } });
      expect(savedPreset()).toMatchObject({ displayName: '山门初遇', scope: 'complete', values: { mode: 'simple', protagonist: { name: '林青' } } });
      expect(Object.keys(persisted.openingPresets)).toEqual(persisted.openingPresetOrder);
    });

    it('reloads the edited profile from the saved draft', async () => {
      const mounted = await createAndAutosave();
      mounted.unmount();

      renderWorkspace(await getOpeningPresets(draftId));

      expect(textbox(field('name'))).toHaveValue('林青');
      expect(within(loadedResult()).getByText('林青')).toBeInTheDocument();
    });
  });

  it('preserves omitted fields separately from explicit empty text', async () => {
    renderWorkspace();
    create('partial');
    const profile = character();
    fireEvent.click(profile.getByRole('checkbox', { name: includes(field('race')) }));
    fireEvent.change(profile.getByRole('textbox', { name: field('race') }), { target: { value: '狐族' } });
    fireEvent.click(profile.getByRole('checkbox', { name: includes(field('race')) }));
    fireEvent.click(profile.getByRole('checkbox', { name: includes(field('gender')) }));
    fireEvent.click(profile.getByRole('checkbox', { name: includes(field('identity')) }));
    fireEvent.change(profile.getByRole('textbox', { name: field('identity') }), { target: { value: '山门散修' } });
    await save();

    expect(savedPreset().values.protagonist).toEqual({ gender: '', identity: '山门散修' });
    expect(savedPreset().values).not.toHaveProperty('mode');
    expect(profile.getByRole('textbox', { name: field('race') })).toBeDisabled();
  });

  it('previews a partial combination in the mode picked beside its name without saving that mode', async () => {
    renderWorkspace();
    create('partial');
    fireEvent.click(character().getByRole('checkbox', { name: includes(field('spiritRoot')) }));
    fireEvent.change(character().getByRole('textbox', { name: field('spiritRoot') }), { target: { value: '火灵根' } });
    fireEvent.click(within(editor().getByRole('group', { name: t('playerMode') })).getByRole('button', { name: 'Normal' }));
    await save();

    expect(within(loadedResult()).getByText(t('got.rolled'))).toBeInTheDocument();
    expect(savedPreset().values).not.toHaveProperty('mode');
  });

  describe('complete opening content', () => {
    it('saves techniques and fortunes with their default details', async () => {
      renderWorkspace();
      create('complete');
      fireEvent.click(editor().getByRole('button', { name: t('addTechnique') }));
      fireEvent.change(textbox(t('openingtechniquefields.techniqueName', { value1: '1' })), { target: { value: '归元诀' } });
      fireEvent.change(textbox(t('openingtechniquefields.techniqueType', { value1: '1' })), { target: { value: '心法' } });
      fireEvent.change(editor().getByRole('spinbutton', { name: t('openingtechniquefields.techniqueProficiency', { value1: '1' }) }), { target: { value: '140' } });
      fireEvent.click(editor().getByRole('button', { name: t('addFortune') }));
      fireEvent.change(textbox(t('openingfortunefields.fortuneName', { value1: '1' })), { target: { value: '天生剑骨' } });
      fireEvent.change(textbox(t('openingfortunefields.fortuneEffect', { value1: '1' })), { target: { value: '剑道修行顺遂' } });
      await save();

      expect(savedPreset().values.protagonist?.techniques).toEqual([{ name: '归元诀', description: '', type: '心法', proficiency: 100 }]);
      expect(savedPreset().values.protagonist?.fortunes).toEqual([{ name: '天生剑骨', description: '剑道修行顺遂' }]);
      expect(within(loadedResult()).getByRole('meter', { name: t('got.proficiency', { value1: '归元诀' }) })).toHaveAttribute('aria-valuenow', '100');
    });

    it('copies an item right after itself under a unique name', async () => {
      renderWorkspace();
      create('complete');
      fireEvent.click(editor().getByRole('button', { name: t('addFortune') }));
      fireEvent.click(editor().getByRole('button', { name: t('addFortune') }));
      const first = t('openingfortunefields.newFortune');
      fireEvent.click(editor().getByRole('button', { name: t('openingitemactions.copy', { value1: first }) }));
      await save();

      expect(savedPreset().values.protagonist?.fortunes?.map(({ name }) => name))
        .toEqual([first, t('openingpresetsworkspace.copy', { value1: first }), `${first} 2`]);
    });

    it('locks custom fortunes, companions and the spiritual root in a mode that rolls them', () => {
      renderWorkspace();
      create('complete');
      fireEvent.click(within(editor().getByRole('group', { name: t('playerMode') })).getByRole('button', { name: 'Normal' }));

      expect(editor().getByRole('button', { name: t('addFortune') })).toBeDisabled();
      expect(editor().getByText(t('fortunesLocked', { value1: 'Normal' }))).toBeInTheDocument();
      expect(editor().getByRole('button', { name: t('addDaoCompanion') })).toBeDisabled();
      expect(textbox(field('spiritRoot'))).toBeDisabled();
      expect(textbox(field('spiritRoot'))).toHaveAttribute('placeholder', t('rolledByPlayer', { value1: 'Normal' }));
    });

    it('adds a companion from the menu and edits it in its dialog', async () => {
      renderWorkspace();
      create('complete');
      fireEvent.click(within(openMenu(t('addDaoCompanion'))).getByRole('menuitem', { name: new RegExp(t('companion.newCompanion')) }));
      const dialog = within(screen.getByRole('dialog', { name: t('companion.newCompanion') }));
      fireEvent.change(dialog.getByRole('textbox', { name: field('name') }), { target: { value: '阿离' } });
      fireEvent.change(dialog.getByRole('textbox', { name: field('clothing') }), { target: { value: '青衫' } });
      fireEvent.click(dialog.getByRole('button', { name: t('companion.done') }));
      await save();

      expect(savedPreset().values.companions).toEqual([{ name: '阿离', clothing: '青衫' }]);
      expect(editor().getByRole('button', { name: t('companion.edit', { value1: '阿离' }) })).toBeInTheDocument();
    });

    it('orders companion fields alike in the companion dialog and in a partial combination', async () => {
      const companionFieldOrder = (container: HTMLElement) => within(container).getAllByRole('textbox').map((input) => input.id.split('-').at(-1));
      renderWorkspace();
      create('partial');
      const partialOrder = companionFieldOrder(editor().getByRole('region', { name: t('partialCurrentCompanionDetails') }));
      create('complete');
      fireEvent.click(within(openMenu(t('addDaoCompanion'))).getByRole('menuitem', { name: new RegExp(t('companion.newCompanion')) }));
      const dialogOrder = companionFieldOrder(screen.getByRole('dialog', { name: t('companion.newCompanion') }));

      expect(dialogOrder.slice(0, 5)).toEqual(['name', 'gender', 'race', 'age', 'realm']);
      expect(partialOrder).toEqual(dialogOrder);
      fireEvent.click(screen.getByRole('button', { name: t('companion.done') }));
      await save();
    });

    it('offers character entries as companions and marks the ones already added', async () => {
      renderWorkspace();
      create('complete');
      openMenu(t('addDaoCompanion'));
      const entry = await screen.findByRole('menuitem', { name: new RegExp('苏晚晴') });
      expect(screen.queryByRole('menuitem', { name: /青云宗/u })).not.toBeInTheDocument();
      fireEvent.click(entry);
      fireEvent.click(within(screen.getByRole('dialog', { name: '苏晚晴' })).getByRole('button', { name: t('companion.done') }));
      await save();
      expect(savedPreset().values.companions).toEqual([{ name: '苏晚晴' }]);

      openMenu(t('addDaoCompanion'));
      expect(await screen.findByRole('menuitem', { name: new RegExp('苏晚晴') })).toHaveAttribute('data-disabled');
    });

    it('saves a generated scenario verbatim', async () => {
      renderWorkspace();
      create('complete');
      fireEvent.change(textbox(t('openingpresetform.scenarioDescription')), { target: { value: '<script>danger()</script> 你来到山门前。' } });
      await save();

      expect(savedPreset().values.opening).toEqual({ kind: 'generated', scene: '<script>danger()</script> 你来到山门前。' });
      expect(within(loadedResult()).getByText(t('got.generated'))).toBeInTheDocument();
    });

    it('saves fixed opening text verbatim and previews its length', async () => {
      renderWorkspace();
      create('complete');
      fireEvent.click(within(editor().getByRole('group', { name: t('openingMethod') })).getByRole('button', { name: t('fixedText') }));
      const text = '**暮色渐深**，你来到山门前。';
      fireEvent.change(textbox(t('openingpresetform.openingContent')), { target: { value: text } });
      await save();

      expect(savedPreset().values.opening).toEqual({ kind: 'fixed', text });
      expect(within(loadedResult()).getByText(t('got.fixedSub', { value1: String([...text].length) }))).toBeInTheDocument();
    });
  });

  describe('copying a preset', () => {
    const originalName = '𠮷'.repeat(150) + '🌙边界名字';
    const initial = { ...empty, openingPresetOrder: [firstId, secondId], openingPresets: {
      [firstId]: { displayName: originalName, scope: 'complete', values: { mode: 'simple', protagonist: { name: '林青' }, companions: [{ name: '阿离', realm: '炼气' }] } },
      [secondId]: { displayName: '山门', scope: 'partial', values: { protagonist: { race: '狐族' } } },
    } } satisfies WorkshopAuthoringOpeningPresetsReadModelV1;

    function copyFirstPreset() {
      persisted = structuredClone(initial);
      renderWorkspace(initial);
      fireEvent.click(screen.getByRole('button', { name: t('openingpresetsworkspace.copyPreset') }));
      return (textbox(t('presetName')) as HTMLInputElement).value;
    }

    function copiedId() {
      return persisted.openingPresetOrder.find((id) => id !== firstId && id !== secondId)!;
    }

    it('preserves a complete name when its code points and the copy suffix fit', () => {
      const copiedName = copyFirstPreset();

      expect(copiedName).toBe(t('openingpresetsworkspace.copy', { value1: originalName }));
    });

    it('saves an edited copy independently of its original', async () => {
      copyFirstPreset();
      fireEvent.change(textbox(field('name')), { target: { value: '林白' } });
      await save();

      expect(persisted.openingPresets[firstId]).toMatchObject({ displayName: originalName, values: { protagonist: { name: '林青' } } });
      expect(openingPresetContentSchema.safeParse(persisted.openingPresets[copiedId()]).success).toBe(true);
      expect(persisted.openingPresets[copiedId()]?.values.protagonist?.name).toBe('林白');
    });

    it('confirms and saves a moved preset order', async () => {
      const copiedName = copyFirstPreset();
      fireEvent.click(screen.getByRole('button', { name: t('openingpresetsworkspace.movePresetDown', { value1: copiedName }) }));
      expect(feedback()).toHaveTextContent(t('openingpresetsworkspace.presetOrderUpdated'));
      await save();

      expect(persisted.openingPresetOrder).toEqual([firstId, secondId, copiedId()]);
    });

    it('deletes the selected preset once the deletion is confirmed', async () => {
      copyFirstPreset();
      await save();
      const copy = copiedId();

      fireEvent.click(screen.getByRole('button', { name: t('openingpresetsworkspace.deletePreset') }));
      fireEvent.click(within(screen.getByRole('dialog', { name: t('openingpresetsworkspace.deleteThisPreset') }))
        .getByRole('button', { name: t('openingpresetsworkspace.deletePreset') }));
      await save();

      expect(persisted.openingPresetOrder).toEqual([firstId, secondId]);
      expect(persisted.openingPresets).not.toHaveProperty(copy);
    });

    it('copies a companion from another preset', async () => {
      persisted = structuredClone(initial);
      renderWorkspace(initial);
      fireEvent.click(within(screen.getByRole('list', { name: t('openingpresetsworkspace.presetOrder') })).getByRole('button', { name: /^山门/u }));
      fireEvent.click(editor().getByRole('checkbox', { name: includes(t('travellingCompanions')) }));
      const menu = openMenu(t('addDaoCompanion'));
      fireEvent.click(within(menu).getByRole('menuitem', { name: /阿离/u }));
      fireEvent.click(within(screen.getByRole('dialog', { name: '阿离' })).getByRole('button', { name: t('companion.done') }));
      await save();

      expect(persisted.openingPresets[secondId]?.values.companions).toEqual([{ name: '阿离', realm: '炼气' }]);
    });
  });

  it('adds and saves a preset beside 200 others', async () => {
    const order = Array.from({ length: 200 }, (_, index) => `entry_019f7920-0000-7000-8001-${String(index).padStart(12, '0')}`);
    persisted = { ...empty, openingPresetOrder: order, openingPresets: Object.fromEntries(order.map((entryId, index) => [
      entryId, { displayName: `Preset ${index}`, scope: 'partial', values: {} },
    ])) };
    renderWorkspace(persisted);
    create('partial');
    expect(screen.getByText(t('presetlist.count', { value1: '201' }))).toBeInTheDocument();
    await save();
    expect(persisted.openingPresetOrder.slice(0, -1)).toEqual(order);
    expect(Object.keys(persisted.openingPresets)).toHaveLength(201);
  });

  it('filters the list by name and clears the search', () => {
    renderWorkspace({ ...empty, openingPresetOrder: [firstId, secondId], openingPresets: {
      [firstId]: { displayName: '青丘', scope: 'complete', values: { mode: 'simple', protagonist: { name: '林青' } } },
      [secondId]: { displayName: '山门', scope: 'partial', values: { protagonist: { race: '狐族' } } },
    } });
    const order = within(screen.getByRole('list', { name: t('openingpresetsworkspace.presetOrder') }));
    fireEvent.change(screen.getByRole('searchbox', { name: t('presetlist.searchLabel') }), { target: { value: '山' } });
    expect(order.getAllByRole('listitem')).toHaveLength(1);

    fireEvent.change(screen.getByRole('searchbox', { name: t('presetlist.searchLabel') }), { target: { value: '无' } });
    fireEvent.click(screen.getByRole('button', { name: t('presetlist.clearSearch') }));
    expect(order.getAllByRole('listitem')).toHaveLength(2);
  });

  it('switches a phone between the list and the editor', () => {
    const { container } = renderWorkspace({ ...empty, openingPresetOrder: [firstId], openingPresets: {
      [firstId]: { displayName: '青丘', scope: 'complete', values: { mode: 'simple', protagonist: { name: '林青' } } },
    } });
    const section = container.querySelector('.c-opening')!;
    expect(section).toHaveAttribute('data-view', 'list');
    fireEvent.click(within(screen.getByRole('list', { name: t('openingpresetsworkspace.presetOrder') })).getByRole('button', { name: /^青丘/u }));
    expect(section).toHaveAttribute('data-view', 'detail');
    fireEvent.click(screen.getByRole('button', { name: t('openingpresetsworkspace.backToPresets') }));
    expect(section).toHaveAttribute('data-view', 'list');
  });

  it('retains local edits when saving encounters a revision conflict', async () => {
    renderWorkspace();
    create('complete');
    fireEvent.change(textbox(field('name')), { target: { value: '尚未提交的人物' } });
    rejectSave = true;
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: t('autosavestatus.saveChangesNow') }));
    });

    await waitFor(() => expect(feedback())
      .toHaveTextContent(translate(authoringMessages, 'en', 'presentworkshopauthoringfailure.theDraftWasUpdatedOnAnotherPageReloadThe')));
    expect(textbox(field('name'))).toHaveValue('尚未提交的人物');
  });

  it('keeps a frozen preset inspectable while disabling mutations', () => {
    const initial = { ...empty, openingPresetOrder: [firstId], openingPresets: { [firstId]: { displayName: '青丘', scope: 'complete', values: { mode: 'simple', protagonist: { name: '林青' } } } } } satisfies WorkshopAuthoringOpeningPresetsReadModelV1;
    renderWorkspace(initial, false);

    expect(textbox(field('name'))).toBeDisabled();
    expect(screen.getByRole('button', { name: t('openingpresetsworkspace.copyPreset') })).toBeDisabled();
    expect(screen.getByRole('button', { name: t('presetlist.new') })).toBeDisabled();
    const order = screen.getByRole('list', { name: t('openingpresetsworkspace.presetOrder') });
    const selectedPreset = within(order).getByRole('button', { current: true });
    expect(selectedPreset).toHaveTextContent('青丘');
    expect(selectedPreset).toHaveTextContent(t('presetlist.complete'));
    expect(selectedPreset).toBeEnabled();
    expect(within(loadedResult()).getByText('林青')).toBeInTheDocument();
  });
});
