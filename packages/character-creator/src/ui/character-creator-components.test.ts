import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { ccText, changeCreatorLocale } from '../i18n';
import { HostOperationEndedError } from '@daoyuan/tavern-runtime/host-operations';
import { createApp, nextTick, type Component } from 'vue';
import { fireEvent, waitFor, within } from '@testing-library/react';
import type { OpeningDirectoryV1 } from '@daoyuan/domain/opening/directory';
import PresetGallery from './PresetGallery.vue';
import AtomicPicker from './AtomicPicker.vue';
import NamedItemEditor from './NamedItemEditor.vue';
import ConflictDialog from './ConflictDialog.vue';
import CharacterCreatorApp from './CharacterCreatorApp.vue';
import type { CharacterCreatorHost } from '../host/character-creator-host';
import { createOpeningDraft, type OpeningDraft } from '@daoyuan/domain/opening/draft';
import { encodeOpeningDirectoryBridgeMessage, openingDirectoryBridgeMessageSchemaV1 } from '@daoyuan/domain/opening/bridge';
import { invalidateRegionalAvailability } from '@daoyuan/embed/host/regional-availability';
import { createOpeningDirectoryClient, type OpeningDirectoryClientState } from '../directory/client';
import type { CharacterCreatorOptions } from '../composables/use-character-creator';
import { creatorFailureOf } from '../diagnostics';
import { OpeningStorageError } from '../persistence/chat-draft';
import { openingPendingSchema, openingTargetSchema } from '../persistence/contracts';
import openingFixture from '../persistence/fixtures/chat-draft-v3-pending-5.3.0.json';

const cleanup: (() => void)[] = [];
beforeEach(() => changeCreatorLocale('zh'));
afterEach(() => changeCreatorLocale('en'));
afterEach(() => cleanup.splice(0).reverse().forEach((dispose) => dispose()));
function render(component: Component, props: Record<string, unknown>) {
  const container = document.createElement('div'); document.body.append(container);
  const app = createApp(component, props); app.mount(container);
  cleanup.push(() => { app.unmount(); container.remove(); });
  return within(container);
}
function enableDialogs() {
    const originalShow = HTMLDialogElement.prototype.showModal;
    const originalClose = HTMLDialogElement.prototype.close;
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    cleanup.push(() => { HTMLDialogElement.prototype.showModal = originalShow; HTMLDialogElement.prototype.close = originalClose; });
}
const directory: OpeningDirectoryV1 = {
  schemaVersion: 1,
  data: {
    sources: [
      { packageId: 'mod:pub_v1_00000000000000000000000000000000.openings', version: '1.0.0', displayName: '青丘开局合集' },
      { packageId: 'mod:pub_v1_00000000000000000000000000000000.sea', version: '2.0.0', displayName: '海潮集' },
    ],
    presets: [
      { source: 0, entryId: 'entry_00000000-0000-7000-8000-000000000001', displayName: '青丘来客', scope: 'complete', values: { mode: 'simple', protagonist: { name: '林青', race: '狐族' } } },
      { source: 1, entryId: 'entry_00000000-0000-7000-8000-000000000002', displayName: '海上灵根', scope: 'partial', values: { protagonist: { spiritRoot: '水灵根' } } },
    ],
    atoms: { protagonist: [0, 1], 'protagonist.name': [0], 'protagonist.race': [0], 'protagonist.spiritRoot': [1] },
  },
};
const sourceUrl = (packageId: string, version: string) => `https://workshop.example/workshop/packages/${encodeURIComponent(packageId)}/releases/${version}`;

describe('character creator accessible controls', () => {
  it('searches the full gallery locally and selects a source-free preset body', async () => {
    const select = vi.fn();
    const view = render(PresetGallery, { state: { status: 'ready', directory, error: null }, disabled: false, sourceUrl, onSelect: select });
    fireEvent.input(view.getByRole('searchbox', { name: '搜索预设' }), { target: { value: '林青' } }); await nextTick();
    expect(view.getByRole('heading', { name: '青丘来客' })).toBeTruthy();
    expect(view.getByRole('link', { name: '查看来源' }).getAttribute('href')).toBe(sourceUrl(directory.data.sources[0]!.packageId, '1.0.0'));
    fireEvent.click(view.getByRole('button', { name: '载入开局' }));
    expect(select).toHaveBeenCalledWith(expect.objectContaining({ displayName: '青丘来客', scope: 'complete' }));
    expect(select.mock.calls[0]![0]).not.toHaveProperty('source');
    fireEvent.click(view.getByRole('button', { name: '局部组合' }));
    fireEvent.input(view.getByRole('searchbox'), { target: { value: '海潮' } }); await nextTick();
    expect(view.getByRole('heading', { name: '海上灵根' })).toBeTruthy();
    expect(view.getByRole('button', { name: '应用组合' })).toBeTruthy();
  });

  it('keeps restricted atomic candidates visible and emits the real resolved value', () => {
    const select = vi.fn();
    const view = render(AtomicPicker, { state: { status: 'ready', directory, error: null }, step: 0, mode: 'normal', field: 'protagonist.spiritRoot', disabled: false, sourceUrl, onSelect: select });
    expect(view.getByText(/需抽取灵根/)).toBeTruthy();
    fireEvent.click(view.getByRole('button', { name: /选用水灵根，来自海潮集/ }));
    expect(select).toHaveBeenCalledWith('protagonist.spiritRoot', '水灵根');
  });

  it('validates a named business item before adding and retains zero proficiency', async () => {
    const save = vi.fn();
    const view = render(NamedItemEditor, { kind: 'technique', onSave: save });
    fireEvent.click(view.getByRole('button', { name: '添加' })); await nextTick();
    expect(view.getByRole('alert').textContent).toContain('填写名称'); expect(save).not.toHaveBeenCalled();
    fireEvent.input(view.getByLabelText(/功法名称/), { target: { value: '归元诀' } });
    fireEvent.input(view.getByLabelText('功法说明'), { target: { value: '凝气归元。' } });
    fireEvent.input(view.getByLabelText('熟练度（%）'), { target: { value: '0' } });
    fireEvent.click(view.getByRole('button', { name: '添加' })); await nextTick();
    expect(save).toHaveBeenCalledWith({ name: '归元诀', description: '凝气归元。', proficiency: 0 });
  });

  it('defaults every conflict to keeping current and commits explicit replacements together', async () => {
    enableDialogs();
    const confirm = vi.fn();
    const view = render(ConflictDialog, { conflicts: [
      { id: 'fortune:剑骨', field: 'protagonist.fortunes', name: '剑骨', existing: { name: '剑骨', description: '原效果' }, incoming: { name: '剑骨', description: '新效果' } },
      { id: 'companion:青枝', field: 'companions', name: '青枝', existing: { name: '青枝' }, incoming: { name: '青枝', race: '狐族' } },
    ], onConfirm: confirm });
    const keeps = view.getAllByRole('radio', { name: '保留' });
    expect(keeps.every((input) => (input as HTMLInputElement).checked)).toBe(true);
    fireEvent.click(view.getAllByRole('radio', { name: '替换' })[1]!); await nextTick();
    fireEvent.click(view.getByRole('button', { name: '应用' }));
    expect(confirm).toHaveBeenCalledWith({ 'fortune:剑骨': 'keep', 'companion:青枝': 'replace' });
  });
});

function renderCreator(draft?: OpeningDraft, presets = directory, hostOverrides: Partial<CharacterCreatorHost> = {},
  connection?: Pick<CharacterCreatorOptions, 'workshopOrigin' | 'directoryClient'>) {
  const scrollIntoView = Element.prototype.scrollIntoView;
  const scrollTo = window.scrollTo;
  Element.prototype.scrollIntoView = () => undefined;
  window.scrollTo = () => undefined;
  cleanup.push(() => { Element.prototype.scrollIntoView = scrollIntoView; window.scrollTo = scrollTo; });
  return render(CharacterCreatorApp, { options: {
    workshopOrigin: 'https://workshop.example',
    host: {
      target: null, initialDraft: draft ? { values: draft, step: 0, pending: null } : null, initialError: null, initialSaveError: null,
      cancel: vi.fn(() => false), saveDraft: vi.fn(), pending: () => null, subscribe: () => () => undefined, maintainCompletedOpening: async () => {}, legacyPresets: () => ({ presets: [], warning: null }),
      ...hostOverrides,
    },
    directoryClient: {
      getSnapshot: () => ({ status: 'ready', directory: presets, error: null }),
      subscribe: () => () => undefined, mountAccess: () => () => undefined,
      load: async () => presets,
    },
    ...connection,
  } });
}

async function clickAndRender(element: HTMLElement) {
  element.focus();
  fireEvent.click(element);
  await nextTick();
}

describe('character creator preset connection', () => {
  const workshopOrigin = 'https://daoyuan.mayuworld.com';
  function renderConnected(host: Partial<CharacterCreatorHost> = {}) {
    const directoryClient = createOpeningDirectoryClient({ workshopOrigin, frameWindow: window });
    cleanup.push(() => directoryClient.dispose());
    return renderCreator(undefined, directory, host, { workshopOrigin, directoryClient });
  }
  afterEach(() => {
    invalidateRegionalAvailability(window, workshopOrigin);
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('lets restored creators edit and save locally before either picker is opened', async () => {
    const marker = vi.fn();
    vi.stubGlobal('fetch', marker);
    const saveDraft = vi.fn();
    const first = renderConnected({ saveDraft, target: {
      avatar: 'card.png', characterName: 'Creator', chatId: 'chat-one', coreVersion: '5.3.0', messageId: 0, swipeId: 0,
    } });
    const name = first.getByRole('textbox', { name: ccText('Name') });
    renderConnected();
    fireEvent.input(name, { target: { value: '青禾' } });
    await waitFor(() => expect(saveDraft).toHaveBeenCalledWith(expect.objectContaining({
      protagonist: expect.objectContaining({ name: '青禾' }),
    }), 0));
    expect(document.querySelector('iframe[src$="/workshop/embed/opening-presets"]')).toBeNull();
    expect(marker).not.toHaveBeenCalled();
  });

  it('keeps the draft editable when the regional marker denies access without a navigation', async () => {
    const navigate = vi.spyOn(HTMLIFrameElement.prototype, 'src', 'set');
    cleanup.push(() => navigate.mockRestore());
    vi.stubGlobal('fetch', async () => new Response(null, { headers: { 'x-daoyuan-region-availability': 'restricted' } }));
    const view = renderConnected();
    const name = view.getByRole('textbox', { name: ccText('Name') });
    fireEvent.input(name, { target: { value: '青禾' } });
    await clickAndRender(view.getByRole('button', { name: ccText('Workshop presets') }));
    expect(await view.findByText(ccText('Workshop presets are unavailable on this network. Switch networks and retry.'))).toBeTruthy();
    expect(view.getByRole('button', { name: ccText('Retry') })).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();
    await clickAndRender(view.getByRole('button', { name: ccText('Return to editor') }));
    expect(name).toHaveProperty('value', '青禾');
  });

  it('reopens a fresh document after an unanswered handshake and displays the recovered presets', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', async () => new Response(null, { status: 503 }));
    const view = renderConnected();
    const name = view.getByRole('textbox', { name: ccText('Name') });
    fireEvent.input(name, { target: { value: '青禾' } });
    const openPicker = () => clickAndRender(view.getByRole('button', { name: ccText('Workshop presets') }));
    const closePicker = () => clickAndRender(view.getByRole('button', { name: ccText('Return to editor') }));
    const accessFrame = () => view.getByTitle<HTMLIFrameElement>(ccText('Workshop preset access'));
    await openPicker();
    await vi.advanceTimersByTimeAsync(0);
    const dead = accessFrame();
    await closePicker();
    await openPicker();
    expect(accessFrame()).toBe(dead);
    await vi.advanceTimersByTimeAsync(12_000);
    expect(view.getByText(ccText('The preset directory is temporarily unavailable. Try again later.'))).toBeTruthy();
    expect(dead.isConnected).toBe(false);
    await closePicker();
    expect(name).toHaveProperty('value', '青禾');

    await openPicker();
    await vi.advanceTimersByTimeAsync(0);
    const source = accessFrame().contentWindow!;
    const send = (data: unknown) => window.dispatchEvent(new MessageEvent('message', { data, source, origin: workshopOrigin }));
    const reply = vi.spyOn(source, 'postMessage').mockImplementation((message) => {
      const { data } = openingDirectoryBridgeMessageSchemaV1.parse(message);
      if (data.type === 'load') send(encodeOpeningDirectoryBridgeMessage({
        type: 'result', nonce: data.nonce, requestId: data.requestId, directoryBytes: JSON.stringify(directory),
      }));
    });
    send(encodeOpeningDirectoryBridgeMessage({ type: 'ready' }));
    await nextTick();
    expect(view.getByRole('heading', { name: '青丘来客' })).toBeTruthy();
    reply.mockRestore();
  });
});

describe('character creator opening recovery', () => {
  function renderRecovery(name = 'Lin') {
    const values = createOpeningDraft();
    values.protagonist.name = name;
    const record = openingPendingSchema.parse({ ...openingFixture.data.pending, layout: 'two-message', values, firstText: null, setupText: 'Lin' });
    let pending: typeof record | null = record;
    let notify!: Parameters<CharacterCreatorHost['subscribe']>[0];
    let finish!: () => void;
    let stop!: (error: HostOperationEndedError) => void;
    const held = new Promise<void>((resolve, reject) => { finish = resolve; stop = reject; });
    const view = renderCreator(values, directory, {
      target: record.target, initialDraft: { values, step: 0, pending: record }, pending: () => pending,
      subscribe: (listener) => { notify = listener; return () => undefined; },
      cancel: () => { stop(new HostOperationEndedError('cancelled')); return true; },
      inspectRecoveryAction: async () => pending?.firstText === null ? 'generate' : 'continue',
      resume: async () => { await held; pending = null; },
      reloadDraft: async () => { await held; return { values, step: 0, pending }; },
    });
    const banner = within(view.getByRole('region', { name: ccText('The previous opening is incomplete') }));
    return { view, banner, notify, finish, saveFirstTurn() {
      pending = { ...record, firstText: 'The gate opens.' };
      notify({ type: 'pending-changed' });
    } };
  }

  it('shows progress and lets the user stop regeneration inside the recovery banner', async () => {
    const { view, banner, notify } = renderRecovery();
    await clickAndRender(await banner.findByRole('button', { name: ccText('Regenerate first turn') }));
    notify({ type: 'progress', message: { key: 'Preparing the first story turn.' } });
    notify({ type: 'operation-state', cancellable: true });
    await nextTick();
    expect(banner.getByRole('button', { name: ccText('Regenerating first turn…') }).hasAttribute('disabled')).toBe(true);
    expect(banner.getByRole('status').textContent).toBe(ccText('Preparing the first story turn.'));
    expect(view.getAllByText(ccText('Preparing the first story turn.'))).toHaveLength(1);
    await clickAndRender(banner.getByRole('button', { name: ccText('Stop') }));
    expect(await banner.findByText(ccText('The operation was stopped.'))).toBeTruthy();
    expect((await banner.findByRole('button', { name: ccText('Regenerate first turn') })).hasAttribute('disabled')).toBe(false);
    expect(banner.queryByRole('button', { name: ccText('Stop') })).toBeNull();
  });

  it('shows the saved first turn as soon as regeneration advances to continuation', async () => {
    const { banner, saveFirstTurn, finish } = renderRecovery();
    await clickAndRender(await banner.findByRole('button', { name: ccText('Regenerate first turn') }));
    saveFirstTurn(); await nextTick();
    expect(banner.getByRole('button', { name: ccText('Continuing opening…') })).toBeTruthy();
    expect(banner.getByText(ccText('The first turn is ready. Continue to use the same text.'))).toBeTruthy();
    finish(); await nextTick();
  });

  it('keeps the overview locked and identifies the unfinished opening when switching steps', async () => {
    const { view } = renderRecovery('');
    await clickAndRender(view.getByRole('button', { name: `05 ${ccText('Opening overview')}` }));
    const footer = within(view.getByRole('contentinfo'));
    expect(footer.getByText(ccText('Unfinished opening'))).toBeTruthy();
    expect(view.getByText(ccText('Complete the unfinished opening above before editing or starting again.'))).toBeTruthy();
    expect(view.getByRole('button', { name: ccText('Complete {section}', { section: ccText('Character and mode') }) }).hasAttribute('disabled')).toBe(true);
    expect(view.queryByText(ccText('Setup is complete. You can start the game.'))).toBeNull();
    for (const key of ['Edit character', 'Edit training', 'Edit companions', 'Edit opening'] as const) {
      expect(view.getByRole('button', { name: ccText(key) }).hasAttribute('disabled')).toBe(true);
    }
  });

  it('keeps Start progress and Stop in the footer after the first checkpoint', async () => {
    const values = createOpeningDraft(); values.protagonist.name = 'Lin';
    const record = openingPendingSchema.parse({ ...openingFixture.data.pending, layout: 'two-message', values, firstText: null, setupText: 'Lin' });
    let notify!: Parameters<CharacterCreatorHost['subscribe']>[0];
    let pending: ReturnType<CharacterCreatorHost['pending']> = null;
    let finish!: () => void;
    const view = renderCreator(values, directory, {
      target: record.target, initialDraft: { values, step: 4, pending }, pending: () => pending,
      subscribe: (listener) => { notify = listener; return () => {}; },
      start: () => new Promise((resolve) => { finish = resolve; }),
    });
    const footer = within(view.getByRole('contentinfo'));
    await clickAndRender(footer.getByRole('button', { name: ccText('Start game') }));
    pending = record; notify({ type: 'pending-changed' });
    notify({ type: 'progress', message: { key: 'Preparing the first story turn.' } });
    notify({ type: 'operation-state', cancellable: true }); await nextTick();
    expect(footer.getByRole('status').textContent).toBe(ccText('Preparing the first story turn.'));
    expect(footer.getByRole('button', { name: ccText('Starting story…') }).hasAttribute('disabled')).toBe(true);
    expect(footer.getByRole('button', { name: ccText('Stop') })).toBeTruthy();
    expect(view.queryByRole('region', { name: ccText('The previous opening is incomplete') })).toBeNull();
    pending = null; finish(); await nextTick();
  });

  it('disables draft reset while the first Start is waiting for its checkpoint', async () => {
    enableDialogs();
    const values = createOpeningDraft(); values.protagonist.name = 'Lin';
    let finish!: () => void;
    const view = renderCreator(values, directory, {
      target: openingTargetSchema.parse(openingFixture.data.pending.target), initialDraft: { values, step: 4, pending: null },
      saveDraft: () => { throw new OpeningStorageError('quota', 'Browser storage is full. Export the draft before retrying.'); },
      start: () => new Promise((resolve) => { finish = resolve; }),
    });
    await clickAndRender(view.getByRole('button', { name: ccText('Start game') }));
    const header = within(view.getByRole('banner'));
    await clickAndRender(header.getByRole('button', { name: ccText('Save and import') }));
    expect(view.getByRole('button', { name: ccText('Reset draft') }).hasAttribute('disabled')).toBe(true);
    expect(view.queryByRole('button', { name: ccText('Confirm reset') })).toBeNull();
    finish(); await nextTick();
  });

  it('keeps the idle recovery label while reloading an unfinished opening', async () => {
    const { banner, view, notify, finish } = renderRecovery();
    await banner.findByRole('button', { name: ccText('Regenerate first turn') });
    notify({ type: 'storage-conflict', message: { key: 'Another window changed this draft. Your edits are preserved. Reload to continue.' } });
    await nextTick();
    expect(view.queryByText(ccText('Another window changed this draft. Your edits are preserved. Reload to continue.'))).toBeNull();
    await clickAndRender(view.getByRole('button', { name: ccText('Reload draft') }));
    expect(banner.getByRole('button', { name: ccText('Regenerate first turn') }).hasAttribute('disabled')).toBe(true);
    expect(banner.queryByRole('button', { name: ccText('Regenerating first turn…') })).toBeNull();
    finish(); await nextTick();
  });

  it('shows an unsaved idle draft after reloading a draft deleted by another window', async () => {
    let notify!: Parameters<CharacterCreatorHost['subscribe']>[0];
    const view = renderCreator(createOpeningDraft(), directory, {
      target: openingTargetSchema.parse(openingFixture.data.pending.target),
      subscribe: (listener) => { notify = listener; return () => {}; }, reloadDraft: async () => null,
    });
    notify({ type: 'storage-conflict', message: { key: 'Another window changed the draft. Reload to continue.' } });
    await nextTick(); await clickAndRender(view.getByRole('button', { name: ccText('Reload draft') }));
    expect(await view.findByText(ccText('Draft not saved yet'))).toBeTruthy();
  });

  it('hides the ready notice when a complete draft has no target chat', async () => {
    const values = createOpeningDraft(); values.protagonist.name = 'Lin';
    const view = renderCreator(values);
    await clickAndRender(view.getByRole('button', { name: `05 ${ccText('Opening overview')}` }));
    expect(view.getByRole('button', { name: ccText('Start game') }).hasAttribute('disabled')).toBe(true);
    expect(view.queryByText(ccText('Setup is complete. You can start the game.'))).toBeNull();
  });

  it('offers another generation after a Tavern failure and keeps the existing worldbook', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const draft = createOpeningDraft();
    draft.protagonist.name = '青禾';
    const pending = openingPendingSchema.parse({ ...openingFixture.data.pending, layout: 'two-message',
      values: draft, firstText: null, setupText: '青禾' });
    const resume = vi.fn(async () => undefined);
    const hostError = Object.assign(new Error('<none>'), { hostOperation: 'generate', hostPhase: 'settled-with-error' });
    let hasRecovery = false;
    const view = renderCreator(draft, directory, {
      target: pending.target,
      start: async () => { hasRecovery = true; throw hostError; },
      pending: () => hasRecovery ? pending : null,
      saveDraft: () => {}, resume,
    });
    await clickAndRender(view.getByRole('button', { name: `05 ${ccText('Opening overview')}` }));
    await clickAndRender(view.getByRole('button', { name: ccText('Start game') }));
    const retry = await view.findByRole('button', { name: ccText('Regenerate first turn') });
    expect(view.queryByRole('button', { name: ccText('Retry with another worldbook') })).toBeNull();
    const banner = within(view.getByRole('region', { name: ccText('The previous opening is incomplete') }));
    expect(banner.getByText(/reason: host\.generate/u).textContent).toContain('outcome: opening-awaiting-generation');
    expect(view.getAllByText(ccText('Tavern could not generate the first turn.'))).toHaveLength(1);
    await clickAndRender(retry);
    expect(resume).toHaveBeenCalledOnce();
    errors.mockRestore();
  });
});

describe('character creator secondary preset pages', () => {
  it('switches English and Chinese controls without changing character content', async () => {
    changeCreatorLocale('en');
    const draft = createOpeningDraft();
    draft.protagonist.name = '林青';
    const view = renderCreator(draft);
    expect(view.getByRole('textbox', { name: /^Name/ }).getAttribute('value') ?? (view.getByRole('textbox', { name: /^Name/ }) as HTMLInputElement).value).toBe('林青');
    expect(document.documentElement.lang).toBe('en');
    expect(view.getByRole('button', { name: /^Next:/ })).toBeTruthy();
    fireEvent.change(view.getByRole('combobox', { name: 'Language' }), { target: { value: 'zh' } });
    await nextTick();
    expect(document.documentElement.lang).toBe('zh');
    expect(view.getByRole('button', { name: /^下一步：/ })).toBeTruthy();
    expect((view.getByRole('textbox', { name: /^姓名/ }) as HTMLInputElement).value).toBe('林青');
  });
  it('shows localized missing details and a complete mode label in the overview', async () => {
    const view = renderCreator(createOpeningDraft('normal'));
    await clickAndRender(within(view.getByRole('navigation', { name: '开局创建步骤' })).getByRole('button', { name: /开局总览/ }));
    expect(view.getByText(/请填写人物姓名/)).toBeTruthy();
    expect(view.getByText(/请先抽取灵根/)).toBeTruthy();
    await clickAndRender(view.getByRole('button', { name: '去完善人物与模式', description: /请填写人物姓名/ }));
    expect(view.getByRole('textbox', { name: /^姓名/ })).toBe(document.activeElement);
    fireEvent.change(view.getByRole('combobox', { name: '语言' }), { target: { value: 'en' } });
    await nextTick();
    await clickAndRender(within(view.getByRole('navigation', { name: 'Opening setup steps' })).getByRole('button', { name: /Opening overview/ }));
    expect(view.getByText(/Normal mode/)).toBeTruthy();
    expect(view.getByRole('button', { name: 'Complete Character and mode', description: /character’s name/ })).toBeTruthy();
  });
  it('opens training presets and restores focus when returning to the editor', async () => {
    changeCreatorLocale('en');
    const view = renderCreator(createOpeningDraft());
    await clickAndRender(within(view.getByRole('navigation', { name: 'Opening setup steps' })).getByRole('button', { name: /Training and fortune/ }));
    for (const label of ['Technique presets', 'Fortune presets']) {
      const trigger = view.getByRole('button', { name: label });
      await clickAndRender(trigger);
      expect(view.getByRole('heading', { name: label })).toBe(document.activeElement);
      await clickAndRender(view.getByRole('button', { name: 'Return to editor' }));
      expect(document.activeElement).toBe(trigger);
    }
  });
  it('localizes the legacy save warning beside its backup action', async () => {
    enableDialogs();
    const view = renderCreator(undefined, directory, {
      legacyPresets: () => ({ presets: [], warning: 'The legacy Jade Slip cannot be read. Its original content is preserved. Export the legacy storage value before repairing it.' }),
    });
    await clickAndRender(view.getByRole('button', { name: '保存与导入' }));
    const dialog = within(view.getByRole('dialog', { name: '保存与导入' }));
    expect(dialog.getByText(/无法读取旧玉简存档/)).toBeTruthy();
    expect(dialog.getByRole('button', { name: '导出备份：旧存档' })).toBeTruthy();
  });
  it('returns from access verification with search, focus and the mounted iframe preserved', async () => {
    let state: OpeningDirectoryClientState = { status: 'access-required', directory: null, error: { code: 'unauthenticated', key: 'Sign in to Workshop to browse presets. Current content is preserved.' } };
    let notify = (_state: OpeningDirectoryClientState) => {};
    const frame = document.createElement('iframe');
    frame.title = '工坊预设访问';
    const view = render(CharacterCreatorApp, { options: {
      workshopOrigin: 'https://workshop.example',
      host: {
        target: null, initialDraft: null, initialError: null, initialSaveError: null,
        cancel: vi.fn(() => false), pending: () => null, subscribe: () => () => undefined, maintainCompletedOpening: async () => {}, legacyPresets: () => ({ presets: [], warning: null }),
      },
      directoryClient: {
        getSnapshot: () => state,
        subscribe: (listener: typeof notify) => { notify = listener; return () => undefined; },
        mountAccess: (container: HTMLElement) => { container.append(frame); return () => frame.remove(); },
        load: async () => directory,
      },
    } });
    await clickAndRender(view.getByRole('button', { name: '选择种族预设' }));
    fireEvent.input(view.getByRole('searchbox'), { target: { value: '狐族' } });
    await nextTick();
    const trigger = view.getByRole('button', { name: '去验证' });
    await clickAndRender(trigger);
    expect(view.queryByRole('searchbox')).toBeNull();
    expect(document.activeElement).toBe(view.getByRole('button', { name: '返回预设' }));
    expect(frame.isConnected).toBe(true);
    await clickAndRender(view.getByRole('button', { name: '返回预设' }));
    expect(view.getByRole('searchbox')).toHaveProperty('value', '狐族');
    expect(document.activeElement).toBe(trigger);
    expect(view.getByTitle('工坊预设访问')).toBe(frame);
    await clickAndRender(trigger);
    state = { status: 'ready', directory, error: null };
    notify(state);
    await nextTick();
    await nextTick();
    expect(view.queryByRole('button', { name: '返回预设' })).toBeNull();
    expect(view.getByRole('searchbox')).toHaveProperty('value', '狐族');
    expect(document.activeElement).toBe(view.getByRole('heading', { name: '种族预设' }));
  });

  it('starts at the form, opens a field directory and returns without losing input or focus', async () => {
    const view = renderCreator();
    expect(view.getByRole('heading', { name: '人物与模式' })).toBeTruthy();
    expect(view.queryByRole('searchbox')).toBeNull();
    fireEvent.input(view.getByRole('textbox', { name: '姓名' }), { target: { value: '青禾' } });
    const trigger = view.getByRole('button', { name: '选择种族预设' });
    await clickAndRender(trigger);
    expect(view.getByRole('heading', { name: '种族预设' })).toBe(document.activeElement);
    expect(view.queryByRole('navigation', { name: '开局创建步骤' })).toBeNull();
    fireEvent.input(view.getByRole('searchbox'), { target: { value: '不存在' } });
    await nextTick();
    expect(view.getByText(/无匹配项/)).toBeTruthy();
    await clickAndRender(view.getByRole('button', { name: '返回编辑' }));
    expect(document.activeElement).toBe(trigger);
    expect((view.getByRole('textbox', { name: '姓名' }) as HTMLInputElement).value).toBe('青禾');
    await clickAndRender(trigger);
    await clickAndRender(view.getByRole('button', { name: /选用狐族/ }));
    expect(document.activeElement).toBe(trigger);
    expect((view.getByLabelText('种族') as HTMLInputElement).value).toBe('狐族');
    expect((view.getByRole('textbox', { name: '姓名' }) as HTMLInputElement).value).toBe('青禾');
  });

  it('preserves a companion edit across directory and save navigation without changing the selected companion', async () => {
    enableDialogs();
    const draft = createOpeningDraft();
    draft.companions = [{ name: '旧同行', race: '旧族' }];
    const view = renderCreator(draft);
    await clickAndRender(view.getByRole('button', { name: /03\s*道侣/u }));
    await clickAndRender(view.getByRole('button', { name: '添加道侣' }));
    fireEvent.input(view.getByRole('textbox', { name: '姓名' }), { target: { value: '新同行' } });
    const trigger = view.getByRole('button', { name: '选择种族预设' });
    await clickAndRender(trigger);
    await clickAndRender(view.getByRole('button', { name: '保存与导入' }));
    await nextTick();
    expect(view.getByRole('dialog', { name: '保存与导入' })).toBeTruthy();
    await clickAndRender(view.getByRole('button', { name: '关闭' }));
    expect(view.queryByRole('heading', { name: '种族预设' })).toBeNull();
    expect((view.getByRole('textbox', { name: '姓名' }) as HTMLInputElement).value).toBe('新同行');
    await clickAndRender(trigger);
    await clickAndRender(view.getByRole('button', { name: /选用狐族/ }));
    expect(document.activeElement).toBe(trigger);
    expect((view.getByRole('textbox', { name: '姓名' }) as HTMLInputElement).value).toBe('新同行');
    expect((view.getByLabelText('种族') as HTMLInputElement).value).toBe('狐族');
    await clickAndRender(view.getByRole('button', { name: '添加' }));
    expect(view.getByRole('button', { name: '新同行' })).toBeTruthy();
    await clickAndRender(view.getByRole('button', { name: '旧同行' }));
    expect(view.getByText('旧同行 · 旧族')).toBeTruthy();
  });
  it('keeps the directory after cancelling a conflict, then applies one explicit replacement and returns', async () => {
    enableDialogs();
    const draft = createOpeningDraft();
    draft.protagonist.fortunes = [{ name: '剑骨', description: '原效果' }];
    const presets = structuredClone(directory);
    presets.data.presets[1] = {
      ...presets.data.presets[1]!, scope: 'partial',
      values: { protagonist: { fortunes: [{ name: '剑骨', description: '新效果' }] } },
    };
    presets.data.atoms['protagonist.fortunes'] = [{ presetIndex: 1, itemIndex: 0 }];
    const view = renderCreator(draft, presets);
    await clickAndRender(within(view.getByRole('navigation', { name: '开局创建步骤' })).getByRole('button', { name: /修行与气运/ }));
    const trigger = view.getByRole('button', { name: '气运预设' });
    await clickAndRender(trigger);
    await clickAndRender(view.getByRole('button', { name: /添加剑骨/ }));
    await clickAndRender(view.getByRole('button', { name: '取消' }));
    expect(view.getByRole('heading', { name: '气运预设' })).toBeTruthy();
    await clickAndRender(view.getByRole('button', { name: '返回编辑' }));
    expect(view.getByText('原效果')).toBeTruthy();
    await clickAndRender(trigger);
    await clickAndRender(view.getByRole('button', { name: /添加剑骨/ }));
    await clickAndRender(view.getByRole('radio', { name: '替换' }));
    await clickAndRender(view.getByRole('button', { name: '应用' }));
    expect(document.activeElement).toBe(trigger);
    expect(view.getByText('新效果')).toBeTruthy();
    expect(view.queryByText('原效果')).toBeNull();
  });

  it('closes a field directory before reloading an externally changed draft', async () => {
    const draft = createOpeningDraft();
    draft.companions = [{ name: '旧同行' }];
    let notify: Parameters<CharacterCreatorHost['subscribe']>[0] = () => undefined;
    const replacement = createOpeningDraft('normal');
    replacement.protagonist.name = '重新载入的人物';
    const view = renderCreator(draft, directory, {
      subscribe: (listener) => { notify = listener; return () => undefined; },
      reloadDraft: async () => ({ values: replacement, step: 0, pending: null }),
    });
    await clickAndRender(view.getByRole('button', { name: /03\s*道侣/u }));
    await clickAndRender(view.getByRole('button', { name: '编辑旧同行' }));
    await clickAndRender(view.getByRole('button', { name: '选择种族预设' }));
    notify({ type: 'storage-conflict', message: { key: 'Another window changed the draft. Reload to continue.' } });
    await nextTick();
    await clickAndRender(view.getByRole('button', { name: '重新载入草稿' }));
    expect(view.queryByRole('heading', { name: '种族预设' })).toBeNull();
    await waitFor(() => expect(view.getByRole('heading', { name: '人物与模式' })).toBe(document.activeElement));
    expect((view.getByRole('textbox', { name: '姓名' }) as HTMLInputElement).value).toBe('重新载入的人物');
  });

});

describe('character creator failure diagnostics', () => {
  function unreadable() {
    const cause = new SyntaxError('Unexpected token n in JSON');
    return creatorFailureOf(new OpeningStorageError('corrupt', 'This chat draft is corrupt. Export its original content before explicitly resetting it.', { cause }),
      'The operation did not complete. Retry.', { operation: 'load-draft', outcome: 'draft-unchanged', subject: { coreVersion: '5.3.0' } });
  }
  it('shows the outcome and copyable diagnostics beside a localized failure', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    cleanup.push(() => { Reflect.deleteProperty(navigator, 'clipboard'); });
    const failure = unreadable();
    const view = renderCreator(undefined, directory, { initialError: failure });
    expect(view.getByText('草稿已损坏，请先导出备份再重置。')).toBeTruthy();
    expect(view.getByText('草稿未被修改。')).toBeTruthy();
    await clickAndRender(view.getByText('诊断详情'));
    const details = view.getByLabelText('诊断详情');
    expect(details.textContent).toContain('reason: storage.corrupt');
    expect(details.textContent).toContain('cause.1: SyntaxError: Unexpected token n in JSON');
    await clickAndRender(view.getByRole('button', { name: '复制诊断信息' }));
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledWith(failure.diagnostic);
    expect(view.getByText('诊断信息已复制。')).toBeTruthy();
  });
  it('offers an explicit reload after an unconfirmed draft write', async () => {
    changeCreatorLocale('en');
    const failure = creatorFailureOf(new OpeningStorageError('unconfirmed', 'The browser did not confirm that the draft was saved. Export a backup before retrying.'),
      'The draft is not saved. Export a backup.', { operation: 'save-draft', outcome: 'draft-unconfirmed' });
    const restored = createOpeningDraft(); restored.protagonist.name = '已保存';
    const reloadDraft = vi.fn(async () => ({ values: restored, step: 0, pending: null }));
    const view = renderCreator(undefined, directory, { initialError: failure, reloadDraft });
    await clickAndRender(view.getByRole('button', { name: 'Reload draft' }));
    expect(reloadDraft).toHaveBeenCalledOnce();
    await waitFor(() => expect(view.queryByRole('button', { name: 'Reload draft' })).toBeNull());
    expect((view.getByRole('textbox', { name: /^Name/ }) as HTMLInputElement).value).toBe('已保存');
  });
  it('keeps the diagnostics selectable when copying is blocked', async () => {
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    changeCreatorLocale('en');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new DOMException('Denied', 'NotAllowedError'); } } });
    cleanup.push(() => { Reflect.deleteProperty(navigator, 'clipboard'); });
    const view = renderCreator(undefined, directory, { initialError: unreadable() });
    await clickAndRender(view.getByText('Diagnostic details'));
    await clickAndRender(view.getByRole('button', { name: 'Copy diagnostics' }));
    await Promise.resolve(); await nextTick();
    expect(view.getByText('Can’t copy. Select the text instead.')).toBeTruthy();
    expect(view.getByLabelText('Diagnostic details').textContent).toContain('operation: load-draft');
    expect(warnings).toHaveBeenCalledWith('Clipboard write failed', expect.objectContaining({ operation: 'copy-creator-diagnostics' }));
  });
});
