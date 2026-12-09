/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider, useLocale } from '@daoyuan/i18n/react';
import { openingValueLabel } from '@daoyuan/release-presentation/domain/opening-preset-fields';
import { uiMessages } from '@daoyuan/ui/messages';

import { openingPresetContentSchema, type OpeningPresetContent } from '@daoyuan/domain/opening/contracts';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopAuthoringOpeningPresetsReadModelV1 } from '@daoyuan/editor/authoring/domain';

import { installEffectTestClock } from '../../__fixtures__/effect-test-runner';
import { getOpeningPresets } from '../../api/opening-presets';
import { messages as authoringMessages } from '../../messages';
import { DraftEditorProvider, WORKSHOP_AUTOSAVE_DEBOUNCE_MS } from '../../state';
import { AutosaveStatus } from '../AutosaveStatus';
import { OpeningPresetsWorkspace } from './OpeningPresetsWorkspace';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => (
  translate(messages, 'en', key, parameters)
);
const ui = (key: keyof typeof uiMessages.en, parameters?: MessageParameters) => (
  translate(uiMessages, 'en', key, parameters)
);
const field = (key: string) => openingValueLabel(key, 'en');
const includes = (label: string) => t('openinglistpresence.includes', { value1: label });
const presetActions = (tone: 'success' | 'error') => ({ label: t('openingpresetsworkspace.openingPresetActions'), tone: ui(tone) });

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
        <OpeningPresetsWorkspace initial={initial} editable={editable} source={source} />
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

function expand(key: keyof typeof messages.en) {
  fireEvent.click(screen.getByText(t(key), { exact: false }));
}

function textbox(name: string) {
  return screen.getByRole('textbox', { name });
}

function newCompleteOpening() {
  fireEvent.click(screen.getByRole('button', { name: t('openingpresetsworkspace.createCompleteOpening') }));
}

function loadedResult() {
  return screen.getByRole('region', { name: t('openingpresetpreview.loadedResult') });
}

function savedPreset(index = 0) {
  return persisted.openingPresets[persisted.openingPresetOrder[index]!]!;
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

  afterEach(() => { vi.unstubAllGlobals(); });

  it('switches between English and Chinese without changing user content', () => {
    render(<LocaleProvider>
      <LocaleControls />
      <clock.Provider>
        <DraftEditorProvider draftId={draftId} revision={empty.revision}>
          <OpeningPresetsWorkspace initial={empty} editable source={source} />
        </DraftEditorProvider>
      </clock.Provider>
    </LocaleProvider>);
    newCompleteOpening();
    fireEvent.change(textbox(t('presetName')), { target: { value: '青丘故事' } });
    fireEvent.change(textbox(field('name')), { target: { value: '林青' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use Chinese' }));
    try {
      expect(textbox(translate(messages, 'zh', 'presetName'))).toHaveValue('青丘故事');
      expect(screen.getByRole('button', { name: translate(messages, 'zh', 'openingpresetsworkspace.createCompleteOpening') })).toBeEnabled();
    } finally {
      fireEvent.click(screen.getByRole('button', { name: 'Use English' }));
    }
    expect(textbox(field('name'))).toHaveValue('林青');
    expect(writes).toHaveLength(0);
  });

  describe('a new complete opening', () => {
    async function createAndAutosave() {
      const mounted = renderWorkspace();
      newCompleteOpening();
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
    fireEvent.click(screen.getByRole('button', { name: t('openingpresetsworkspace.createPartialCombination') }));
    const profile = within(screen.getByRole('group', { name: t('characterDetails') }));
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

  describe('complete opening content', () => {
    it('saves techniques and fortunes with their default details', async () => {
      renderWorkspace();
      newCompleteOpening();
      expand('techniquesAndFortunes');
      fireEvent.click(screen.getByRole('button', { name: t('addTechnique') }));
      fireEvent.change(textbox(t('openingtechniquefields.techniqueName', { value1: '1' })), { target: { value: '归元诀' } });
      fireEvent.click(screen.getByRole('checkbox', { name: includes(t('openingtechniquefields.techniqueProficiency', { value1: '1' })) }));
      fireEvent.click(screen.getByRole('button', { name: t('addFortune') }));
      fireEvent.change(textbox(t('openingfortunefields.fortuneName', { value1: '1' })), { target: { value: '天生剑骨' } });
      await save();

      expect(savedPreset().values.protagonist?.techniques).toEqual([{ name: '归元诀', description: '', proficiency: 0 }]);
      expect(savedPreset().values.protagonist?.fortunes).toEqual([{ name: '天生剑骨', description: '' }]);
    });

    it('saves a traveling companion', async () => {
      renderWorkspace();
      newCompleteOpening();
      expand('travellingCompanions');
      fireEvent.click(screen.getByRole('button', { name: t('addDaoCompanion') }));
      const companion = screen.getByRole('region', { name: t('openingcompanionlist.daoCompanion', { value1: '1' }) });
      fireEvent.change(within(companion).getByRole('textbox', { name: field('name') }), { target: { value: '阿离' } });
      fireEvent.change(within(companion).getByRole('textbox', { name: field('clothing') }), { target: { value: '青衫' } });
      await save();

      expect(savedPreset().values.companions).toEqual([{ name: '阿离', clothing: '青衫' }]);
    });

    it('previews scenario markup as text without executing it', () => {
      renderWorkspace();
      newCompleteOpening();
      expand('scenarioAndOpening');
      fireEvent.click(screen.getByRole('checkbox', { name: includes(t('openingpresetform.opening')) }));
      fireEvent.change(textbox(t('openingpresetform.scenarioDescription')), { target: { value: '<script>danger()</script> 你来到山门前。' } });

      expect(within(loadedResult()).getByText(/<script>danger/u)).toBeInTheDocument();
    });

    it('saves fixed opening text verbatim and previews it as text', async () => {
      renderWorkspace();
      newCompleteOpening();
      expand('scenarioAndOpening');
      fireEvent.click(screen.getByRole('checkbox', { name: includes(t('openingpresetform.opening')) }));
      fireEvent.change(screen.getByRole('combobox', { name: t('openingMethod') }), { target: { value: 'fixed' } });
      fireEvent.change(textbox(t('openingpresetform.openingContent')), { target: { value: '**暮色渐深**，你来到山门前。' } });
      await save();

      expect(savedPreset().values.opening).toEqual({ kind: 'fixed', text: '**暮色渐深**，你来到山门前。' });
      expect(within(loadedResult()).getByText(/\*\*暮色渐深\*\*/u)).toBeInTheDocument();
    });
  });

  describe('copying a preset', () => {
    const originalName = '青'.repeat(94) + '🌙边界名字';
    const initial = { ...empty, openingPresetOrder: [firstId, secondId], openingPresets: {
      [firstId]: { displayName: originalName, scope: 'complete', values: { mode: 'simple', protagonist: { name: '林青' } } },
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

    it('names the copy within the length limit without splitting a character', () => {
      const copiedName = copyFirstPreset();

      expect(new TextDecoder().decode(new TextEncoder().encode(copiedName))).toBe(copiedName);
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
      fireEvent.click(screen.getByRole('button', { name: ui('viewFeedback', presetActions('success')) }));
      expect(screen.getByRole('dialog', { name: ui('feedbackDetails', presetActions('success')) }))
        .toHaveTextContent(t('openingpresetsworkspace.presetOrderUpdated'));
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
  });

  it('retains local edits when saving encounters a revision conflict', async () => {
    renderWorkspace();
    newCompleteOpening();
    fireEvent.change(textbox(field('name')), { target: { value: '尚未提交的人物' } });
    rejectSave = true;
    fireEvent.click(screen.getByRole('button', { name: t('autosavestatus.saveChangesNow') }));
    fireEvent.click(await screen.findByRole('button', { name: ui('viewFeedback', presetActions('error')) }));

    expect(await screen.findByRole('dialog', { name: ui('feedbackDetails', presetActions('error')) }))
      .toHaveTextContent(translate(authoringMessages, 'en', 'presentworkshopauthoringfailure.theDraftWasUpdatedOnAnotherPageReloadThe'));
    expect(textbox(field('name'))).toHaveValue('尚未提交的人物');
    expect(persisted.openingPresetOrder).toEqual([]);
  });

  it('keeps a frozen preset inspectable while disabling mutations', () => {
    const initial = { ...empty, openingPresetOrder: [firstId], openingPresets: { [firstId]: { displayName: '青丘', scope: 'complete', values: { mode: 'simple', protagonist: { name: '林青' } } } } } satisfies WorkshopAuthoringOpeningPresetsReadModelV1;
    renderWorkspace(initial, false);

    expect(textbox(field('name'))).toBeDisabled();
    expect(screen.getByRole('button', { name: t('openingpresetsworkspace.copyPreset') })).toBeDisabled();
    expect(screen.getByRole('button', { name: t('openingpresetsworkspace.createCompleteOpening') })).toBeDisabled();
    const order = screen.getByRole('list', { name: t('openingpresetsworkspace.presetOrder') });
    const selectedPreset = within(order).getByRole('button', { pressed: true });
    expect(selectedPreset).toHaveTextContent('青丘');
    expect(selectedPreset).toHaveTextContent(t('openingpresetsworkspace.completeOpening'));
    expect(selectedPreset).toBeEnabled();
    expect(within(loadedResult()).getByText('林青')).toBeInTheDocument();
  });
});
