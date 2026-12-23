import { openingIssueMessages } from '../opening-messages';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { ccText, changeCreatorLocale, CreatorError } from '../i18n';
import { HostOperationEndedError } from '@daoyuan/tavern-runtime/host-operations';
import { createApp, nextTick, type Component } from 'vue';
import { fireEvent, waitFor, within } from '@testing-library/react';
import { createVirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';
import type { OpeningDirectoryV1 } from '@daoyuan/domain/opening/directory';
import PresetGallery from './PresetGallery.vue';
import AtomicPicker from './AtomicPicker.vue';
import ItemEditorDialog from './ItemEditorDialog.vue';
import ConflictDialog from './ConflictDialog.vue';
import SaveDialog from './SaveDialog.vue';
import CharacterCreatorApp from './CharacterCreatorApp.vue';
import type { CharacterCreatorHost } from '../host/character-creator-host';
import { OPENING_PARAGRAPH_MAX_LENGTH } from '@daoyuan/domain/opening/contracts';
import { createOpeningDraft, type OpeningDraft } from '@daoyuan/domain/opening/draft';
import { encodeOpeningDirectoryBridgeMessage, openingDirectoryBridgeMessageSchemaV1 } from '@daoyuan/domain/opening/bridge';
import { invalidateRegionalAvailability, recordRegionalAvailability } from '@daoyuan/embed/host/regional-availability';
import { createOpeningDirectoryClient, type OpeningDirectoryClientState } from '../directory/client';
import type { CharacterCreatorOptions } from '../composables/use-character-creator';
import { openingModeRules } from '@daoyuan/rules/opening';
import { DEFAULT_OPENING_CORE_VERSION } from '@daoyuan/content/versioning/cards';
import { creatorFailureOf } from '../diagnostics';
import { OpeningStorageError } from '../persistence/chat-draft';
import { openingChatDraftCodec, openingPendingSchema, openingTargetSchema } from '../persistence/contracts';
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
    fireEvent.click(view.getByRole('button', { name: ccText('Load opening') }));
    expect(select).toHaveBeenCalledWith(expect.objectContaining({ displayName: '青丘来客', scope: 'complete' }));
    expect(select.mock.calls[0]![0]).not.toHaveProperty('source');
    fireEvent.click(view.getByRole('button', { name: '局部组合' }));
    fireEvent.input(view.getByRole('searchbox'), { target: { value: '海潮' } }); await nextTick();
    expect(view.getByRole('heading', { name: '海上灵根' })).toBeTruthy();
    expect(view.getByRole('button', { name: '应用组合' })).toBeTruthy();
  });

  it('finds a partial preset by its single companion', async () => {
    const companionOnly: OpeningDirectoryV1 = { schemaVersion: 1, data: { ...directory.data, presets: [...directory.data.presets,
      { source: 1, entryId: 'entry_00000000-0000-7000-8000-000000000003', displayName: '海边相遇', scope: 'partial', values: { companion: { name: '明月', backstory: '渔村长大' } } }] } };
    const view = render(PresetGallery, { state: { status: 'ready', directory: companionOnly, error: null }, disabled: false, sourceUrl, onSelect: vi.fn() });
    fireEvent.click(view.getByRole('button', { name: '局部组合' }));
    fireEvent.input(view.getByRole('searchbox'), { target: { value: '渔村' } }); await nextTick();
    expect(view.getByRole('heading', { name: '海边相遇' })).toBeTruthy();
  });

  it('keeps restricted atomic candidates visible and emits the real resolved value', () => {
    const select = vi.fn();
    const view = render(AtomicPicker, { state: { status: 'ready', directory, error: null }, step: 0, mode: 'normal', field: 'protagonist.spiritRoot', disabled: false, sourceUrl, onSelect: select });
    expect(view.getByText(/需抽取灵根/)).toBeTruthy();
    fireEvent.click(view.getByRole('button', { name: /选用水灵根，来自海潮集/ }));
    expect(select).toHaveBeenCalledWith('protagonist.spiritRoot', '水灵根');
  });

  it('validates a named business item before adding and retains zero proficiency', async () => {
    enableDialogs();
    const save = vi.fn();
    const view = render(ItemEditorDialog, { kind: 'technique', title: '添加功法', onSave: save });
    fireEvent.click(view.getByRole('button', { name: '添加' })); await nextTick();
    expect(view.getByRole('alert').textContent).toContain('填写名称'); expect(save).not.toHaveBeenCalled();
    fireEvent.input(view.getByLabelText(/功法名称/), { target: { value: '归元诀' } });
    fireEvent.input(view.getByLabelText('功法说明'), { target: { value: '凝气归元。' } });
    fireEvent.input(view.getByLabelText('熟练度（%）'), { target: { value: '0' } });
    fireEvent.click(view.getByRole('button', { name: '添加' })); await nextTick();
    expect(save).toHaveBeenCalledWith({ name: '归元诀', description: '凝气归元。', proficiency: 0 });
  });

  it.each([
    { kind: 'technique', item: { name: '归元诀', description: '', proficiency: 120 }, field: null },
    { kind: 'fortune', item: { name: '剑骨', description: '炁'.repeat(OPENING_PARAGRAPH_MAX_LENGTH + 1) }, field: 'Fortune effect' },
    { kind: 'companion', item: { name: '明月', race: '狐'.repeat(OPENING_PARAGRAPH_MAX_LENGTH + 1) }, field: 'Race' },
  ] as const)('names the $kind field to correct without its value', async ({ kind, item, field }) => {
    enableDialogs();
    const save = vi.fn();
    const view = render(ItemEditorDialog, { kind, title: '编辑', item, onSave: save });
    fireEvent.submit(view.getByRole('dialog').querySelector('form')!); await nextTick();
    expect(view.getByRole('alert').textContent?.trim()).toBe(field === null ? ccText('Proficiency must be between 0 and 100.')
      : ccText('Correct {field}: {reason}', { field: ccText(field), reason: ccText('contentTooLong') }));
    expect(save).not.toHaveBeenCalled();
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
  connection?: Pick<CharacterCreatorOptions, 'workshopOrigin' | 'directoryClient' | 'timers'>) {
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
      inspectRecoveryAction: async () => 'continue', savedPending: () => false,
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
  /** One virtual clock times the creator's autosave and its directory client. */
  function renderConnected(host: Partial<CharacterCreatorHost> = {}) {
    const timers = createVirtualTimers();
    const directoryClient = createOpeningDirectoryClient({ workshopOrigin, frameWindow: window, timers: timers.port });
    cleanup.push(() => directoryClient.dispose());
    return { ...renderCreator(undefined, directory, host, { workshopOrigin, directoryClient, timers: timers.port }), timers };
  }
  afterEach(() => {
    invalidateRegionalAvailability(window, workshopOrigin);
    vi.unstubAllGlobals();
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
    first.timers.advance(399);
    expect(saveDraft).not.toHaveBeenCalled();
    first.timers.advance(1);
    expect(saveDraft).toHaveBeenCalledWith(expect.objectContaining({
      protagonist: expect.objectContaining({ name: '青禾' }),
    }), 0);
    expect(document.querySelector('iframe[src$="/workshop/embed/opening-presets"]')).toBeNull();
    expect(marker).not.toHaveBeenCalled();
  });

  it('keeps the draft editable without a navigation once Workshop has denied this network', async () => {
    const navigate = vi.spyOn(HTMLIFrameElement.prototype, 'src', 'set');
    cleanup.push(() => navigate.mockRestore());
    const marker = vi.fn();
    vi.stubGlobal('fetch', marker);
    recordRegionalAvailability(window, workshopOrigin, 'restricted');
    const view = renderConnected();
    const name = view.getByRole('textbox', { name: ccText('Name') });
    fireEvent.input(name, { target: { value: '青禾' } });
    await clickAndRender(view.getByRole('button', { name: ccText('Workshop presets') }));
    expect(await view.findByText(ccText('Workshop presets are unavailable on this network. Switch networks and retry.'))).toBeTruthy();
    expect(view.getByRole('button', { name: ccText('Retry') })).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();
    expect(marker).not.toHaveBeenCalled();
    await clickAndRender(view.getByRole('button', { name: ccText('Return to editor') }));
    expect(name).toHaveProperty('value', '青禾');
  });

  it('reopens a fresh document after an unanswered handshake and displays the recovered presets', async () => {
    const reported = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async () => new Response(null, { status: 503 }));
    const view = renderConnected();
    const name = view.getByRole('textbox', { name: ccText('Name') });
    fireEvent.input(name, { target: { value: '青禾' } });
    const openPicker = () => clickAndRender(view.getByRole('button', { name: ccText('Workshop presets') }));
    const closePicker = () => clickAndRender(view.getByRole('button', { name: ccText('Return to editor') }));
    const accessFrame = () => view.getByTitle<HTMLIFrameElement>(ccText('Workshop preset access'));
    await openPicker();
    const dead = await view.findByTitle<HTMLIFrameElement>(ccText('Workshop preset access'));
    await closePicker();
    await openPicker();
    expect(accessFrame()).toBe(dead);
    view.timers.advance(11_999);
    await nextTick();
    expect(view.queryByText(ccText('The preset directory is temporarily unavailable. Try again later.'))).toBeNull();
    view.timers.advance(1);
    await nextTick();
    expect(view.getByText(ccText('The preset directory is temporarily unavailable. Try again later.'))).toBeTruthy();
    expect(reported).toHaveBeenCalledOnce();
    expect(dead.isConnected).toBe(false);
    await closePicker();
    expect(name).toHaveProperty('value', '青禾');

    await openPicker();
    const source = (await view.findByTitle<HTMLIFrameElement>(ccText('Workshop preset access'))).contentWindow!;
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
    const cancel = vi.fn(() => { stop(new HostOperationEndedError('cancelled')); return true; });
    const view = renderCreator(values, directory, {
      target: record.target, initialDraft: { values, step: 0, pending: record }, pending: () => pending,
      subscribe: (listener) => { notify = listener; return () => undefined; },
      cancel,
      inspectRecoveryAction: async () => pending?.firstText === null ? 'generate' : 'continue',
      resume: async () => { await held; pending = null; },
      reloadDraft: async () => { await held; return { values, step: 0, pending }; },
    });
    const banner = within(view.getByRole('region', { name: ccText('The previous opening is incomplete') }));
    return { view, banner, notify, finish, cancel, saveFirstTurn() {
      pending = { ...record, firstText: 'The gate opens.' };
      notify({ type: 'pending-changed' });
    } };
  }

  it('names a verified opening awaiting cleanup as saved, through a draft conflict', async () => {
    const values = createOpeningDraft(); values.protagonist.name = 'Lin';
    values.opening = { kind: 'fixed', text: 'The gate opens.' };
    const record = openingPendingSchema.parse({ ...openingFixture.data.pending, layout: 'two-message', values, firstText: 'The gate opens.', setupText: 'Lin' });
    let pending: typeof record | null = null;
    let saved = false;
    let notify!: Parameters<CharacterCreatorHost['subscribe']>[0];
    const cleanupKey = 'Opening saved. This browser kept its local recovery record. Clean it up below, then refresh the chat.' as const;
    const view = renderCreator(values, directory, {
      target: record.target, pending: () => pending, savedPending: () => saved,
      subscribe: (listener) => { notify = listener; return () => undefined; },
      start: async () => {
        // The server copy is verified; deleting the checkpoint failed.
        pending = record; saved = true;
        notify({ type: 'pending-changed' });
        notify({ type: 'progress', message: { key: cleanupKey } });
      },
    });
    await clickAndRender(view.getAllByRole('button', { name: ccText('Start game') })[0]!);
    const banner = within(await view.findByRole('region', { name: ccText('The opening was saved') }));
    expect(view.queryByRole('region', { name: ccText('The previous opening is incomplete') })).toBeNull();
    expect(banner.getByRole('button', { name: ccText('Clean up the recovery record') })).toBeTruthy();
    expect(view.getByText(ccText(cleanupKey))).toBeTruthy();
    // A newer draft elsewhere still requires a reload, and the save stays named.
    notify({ type: 'storage-conflict', message: { key: 'Another window changed this draft. Your edits are preserved. Reload to continue.' } });
    await nextTick();
    expect(view.getByRole('region', { name: ccText('The opening was saved') })).toBeTruthy();
    expect(banner.getByRole('button', { name: ccText('Clean up the recovery record') }).hasAttribute('disabled')).toBe(true);
  });

  it('shows progress and lets the user stop regeneration inside the recovery banner', async () => {
    const { view, banner, notify, cancel } = renderRecovery();
    await clickAndRender(await banner.findByRole('button', { name: ccText('Regenerate first turn') }));
    notify({ type: 'progress', message: { key: 'Preparing the first story turn.' } });
    notify({ type: 'operation-state', cancellable: true });
    await nextTick();
    expect(banner.getByRole('button', { name: ccText('Regenerating first turn…') }).hasAttribute('disabled')).toBe(true);
    expect(banner.getByRole('status').textContent).toBe(ccText('Preparing the first story turn.'));
    expect(view.getAllByText(ccText('Preparing the first story turn.'))).toHaveLength(1);
    const stop = banner.getByRole('button', { name: ccText('Stop') });
    fireEvent.click(stop, { detail: 2 });
    expect(cancel).not.toHaveBeenCalled();
    await clickAndRender(stop);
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

  it('keeps the overview locked and identifies the unfinished opening', async () => {
    const { view } = renderRecovery('');
    expect(within(view.getByRole('banner')).getByText(ccText('Unfinished opening'))).toBeTruthy();
    const overview = within(view.getByRole('complementary'));
    expect(overview.getByText(ccText('Complete the unfinished opening above before editing or starting again.'))).toBeTruthy();
    expect(overview.getByRole('button', { name: ccText('Complete {section}', { section: ccText('Character and mode') }) }).hasAttribute('disabled')).toBe(true);
    expect(overview.queryByText(ccText('Setup is complete. You can start the game.'))).toBeNull();
    for (const key of ['Edit fortunes', 'Edit techniques', 'Edit companions', 'Edit opening'] as const) {
      expect(overview.getByRole('button', { name: ccText(key) }).hasAttribute('disabled')).toBe(true);
    }
  });

  it('keeps Start progress in the top bar and Stop beside Start after the first checkpoint', async () => {
    const values = createOpeningDraft(); values.protagonist.name = 'Lin';
    const record = openingPendingSchema.parse({ ...openingFixture.data.pending, layout: 'two-message', values, firstText: null, setupText: 'Lin' });
    let notify!: Parameters<CharacterCreatorHost['subscribe']>[0];
    let pending: ReturnType<CharacterCreatorHost['pending']> = null;
    let finish!: () => void;
    const view = renderCreator(values, directory, {
      target: record.target, initialDraft: { values, step: 3, pending }, pending: () => pending,
      subscribe: (listener) => { notify = listener; return () => {}; },
      start: () => new Promise((resolve) => { finish = resolve; }),
    });
    const overview = within(view.getByRole('complementary'));
    await clickAndRender(overview.getByRole('button', { name: ccText('Start game') }));
    pending = record; notify({ type: 'pending-changed' });
    notify({ type: 'progress', message: { key: 'Preparing the first story turn.' } });
    notify({ type: 'operation-state', cancellable: true }); await nextTick();
    expect(within(view.getByRole('banner')).getAllByRole('status')[0]!.textContent).toBe(ccText('Preparing the first story turn.'));
    expect(overview.getByRole('button', { name: ccText('Starting story…') }).hasAttribute('disabled')).toBe(true);
    expect(overview.getByRole('button', { name: ccText('Stop') })).toBeTruthy();
    expect(view.queryByRole('region', { name: ccText('The previous opening is incomplete') })).toBeNull();
    pending = null; finish(); await nextTick();
  });

  it('disables draft reset while the first Start is waiting for its checkpoint', async () => {
    enableDialogs();
    const values = createOpeningDraft(); values.protagonist.name = 'Lin';
    let finish!: () => void;
    const view = renderCreator(values, directory, {
      target: openingTargetSchema.parse(openingFixture.data.pending.target), initialDraft: { values, step: 3, pending: null },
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
    expect(view.getAllByText(ccText('Another window changed this draft. Your edits are preserved. Reload to continue.'))).toHaveLength(1);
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
    // The reload message takes the top bar's status; the save state stays on its tooltip.
    expect(await within(view.getByRole('banner')).findByText(ccText('This chat’s draft was reloaded.'))).toBeTruthy();
    expect(view.getByTitle(ccText('Draft not saved yet'))).toBeTruthy();
  });

  it('hides the ready notice when a complete draft has no target chat', async () => {
    const values = createOpeningDraft(); values.protagonist.name = 'Lin';
    const view = renderCreator(values);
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
    await clickAndRender(view.getByRole('button', { name: ccText('Start game') }));
    const retry = await view.findByRole('button', { name: ccText('Regenerate first turn') });
    expect(view.queryByRole('button', { name: ccText('Retry with another worldbook') })).toBeNull();
    const banner = within(view.getByRole('region', { name: ccText('The previous opening is incomplete') }));
    expect(banner.getByText(/Host operation: generate/u).textContent).toContain('Creator outcome: opening-awaiting-generation');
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
    expect(within(view.getByRole('navigation', { name: 'Opening setup steps' })).getByRole('button', { name: '02 Training and fortune' })).toBeTruthy();
    await clickAndRender(view.getByRole('button', { name: 'More options' }));
    fireEvent.change(view.getByRole('combobox', { name: 'Language' }), { target: { value: 'zh' } });
    await nextTick();
    expect(document.documentElement.lang).toBe('zh');
    expect(within(view.getByRole('navigation', { name: '开局创建步骤' })).getByRole('button', { name: '02 修行与气运' })).toBeTruthy();
    expect((view.getByRole('textbox', { name: /^姓名/ }) as HTMLInputElement).value).toBe('林青');
  });
  it('shows localized missing details and a complete mode label in the overview', async () => {
    const view = renderCreator(createOpeningDraft('normal'));
    const overview = within(view.getByRole('complementary', { name: '未填写姓名' }));
    expect(overview.getByText(openingIssueMessages.zh.protagonistNameRequired)).toBeTruthy();
    expect(overview.getByRole('button', { name: '开始游戏' })).toHaveProperty('disabled', true);
    expect(view.getByText(/请先抽取灵根/)).toBeTruthy();
    await clickAndRender(view.getByRole('button', { name: ccText('Complete {section}', { section: ccText('Character and mode') }), description: openingIssueMessages.zh.protagonistNameRequired }));
    expect(view.getByRole('textbox', { name: /^姓名/ })).toBe(document.activeElement);
    await clickAndRender(view.getByRole('button', { name: '更多选项' }));
    fireEvent.change(view.getByRole('combobox', { name: '语言' }), { target: { value: 'en' } });
    await nextTick();
    expect(view.getByText(/Normal mode/)).toBeTruthy();
    expect(view.getByRole('button', { name: ccText('Complete {section}', { section: ccText('Character and mode') }), description: openingIssueMessages.en.protagonistNameRequired })).toBeTruthy();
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
    const trigger = view.getByRole('button', { name: ccText('Verify access') });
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
    await clickAndRender(within(view.getByRole('navigation', { name: '开局创建步骤' })).getByRole('button', { name: '03 道侣' }));
    await clickAndRender(view.getByRole('button', { name: '添加道侣' }));
    fireEvent.input(view.getByRole('textbox', { name: '姓名' }), { target: { value: '新同行' } });
    const trigger = view.getByRole('button', { name: '选择种族预设' });
    await clickAndRender(trigger);
    await clickAndRender(view.getByRole('button', { name: '保存与导入' }));
    await nextTick();
    await clickAndRender(within(view.getByRole('dialog', { name: '保存与导入' })).getByRole('button', { name: '关闭' }));
    expect(view.queryByRole('heading', { name: '种族预设' })).toBeNull();
    expect((view.getByRole('textbox', { name: '姓名' }) as HTMLInputElement).value).toBe('新同行');
    await clickAndRender(trigger);
    await clickAndRender(view.getByRole('button', { name: /选用狐族/ }));
    expect(document.activeElement).toBe(trigger);
    expect((view.getByRole('textbox', { name: '姓名' }) as HTMLInputElement).value).toBe('新同行');
    expect((view.getByLabelText('种族') as HTMLInputElement).value).toBe('狐族');
    await clickAndRender(view.getByRole('button', { name: '添加' }));
    await clickAndRender(view.getByRole('button', { name: '旧同行' }));
    expect(view.getByRole('button', { name: '旧同行' }).getAttribute('aria-expanded')).toBe('true');
    expect(view.getByRole('button', { name: '新同行' }).getAttribute('aria-expanded')).toBe('false');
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
    enableDialogs();
    const draft = createOpeningDraft();
    draft.companions = [{ name: '旧同行' }];
    let notify: Parameters<CharacterCreatorHost['subscribe']>[0] = () => undefined;
    const replacement = createOpeningDraft('normal');
    replacement.protagonist.name = '重新载入的人物';
    const view = renderCreator(draft, directory, {
      subscribe: (listener) => { notify = listener; return () => undefined; },
      reloadDraft: async () => ({ values: replacement, step: 0, pending: null }),
    });
    await clickAndRender(within(view.getByRole('navigation', { name: '开局创建步骤' })).getByRole('button', { name: '03 道侣' }));
    await clickAndRender(view.getByRole('button', { name: '编辑旧同行' }));
    await clickAndRender(view.getByRole('button', { name: '选择种族预设' }));
    notify({ type: 'storage-conflict', message: { key: 'Another window changed the draft. Reload to continue.' } });
    await nextTick();
    await clickAndRender(view.getByRole('button', { name: ccText('Reload draft') }));
    expect(view.queryByRole('heading', { name: '种族预设' })).toBeNull();
    await waitFor(() => expect(view.getByRole('heading', { name: '人物与模式' })).toBe(document.activeElement));
    expect((view.getByRole('textbox', { name: '姓名' }) as HTMLInputElement).value).toBe('重新载入的人物');
  });

});

describe('character creator redesigned workspace', () => {
  it('selects a mode from the ledger and describes its rules', async () => {
    const view = renderCreator(createOpeningDraft('simple'));
    const modes = within(view.getByRole('group', { name: ccText('Opening mode') }));
    await clickAndRender(modes.getByRole('button', { name: ccText('Hard') }));
    const hard = modes.getByRole('button', { name: ccText('Hard') });
    expect(hard.getAttribute('aria-pressed')).toBe('true');
    expect(modes.getByRole('button', { name: ccText('Easy') }).getAttribute('aria-pressed')).toBe('false');
    expect(document.getElementById(hard.getAttribute('aria-describedby')!)?.textContent)
      .toContain(ccText('{count} rolls', { count: openingModeRules('hard', DEFAULT_OPENING_CORE_VERSION).spiritRootRolls }));
    expect(modes.getByText(ccText('Start as a mortal with five spirit root rolls and five fortune rolls. No companions.'))).toBeTruthy();
  });

  it('edits a long sheet field in the larger editor and keeps the text in the sheet', async () => {
    enableDialogs();
    const view = renderCreator(createOpeningDraft('simple'));
    const label = ccText('Appearance description');
    const text = '白衣胜雪，眉间一点朱砂。';
    const trigger = view.getByRole('button', { name: ccText('Expand {label}', { label }) });
    await clickAndRender(trigger);
    const editor = within(view.getByRole('dialog', { name: label }));
    fireEvent.input(editor.getByRole('textbox', { name: label }), { target: { value: text } });
    await nextTick();
    expect(editor.getByText(new RegExp(`^${text.length} / `, 'u'))).toBeTruthy();
    await clickAndRender(editor.getByRole('button', { name: ccText('Done') }));
    expect(view.queryByRole('dialog', { name: label })).toBeNull();
    expect((view.getByRole('textbox', { name: label }) as HTMLTextAreaElement).value).toBe(text);
    expect(document.activeElement).toBe(trigger);
  });

  it('undoes a mode change from the top bar', async () => {
    const view = renderCreator(createOpeningDraft('simple'));
    const undo = view.getByRole('button', { name: ccText('Undo') });
    expect(undo).toHaveProperty('disabled', true);
    await clickAndRender(within(view.getByRole('group', { name: ccText('Opening mode') })).getByRole('button', { name: ccText('Normal') }));
    await clickAndRender(view.getByRole('button', { name: ccText('Undo') }));
    expect(within(view.getByRole('group', { name: ccText('Opening mode') })).getByRole('button', { name: ccText('Easy') }).getAttribute('aria-pressed')).toBe('true');
  });

  it('selects another result from a 5.7 ten-roll without spending more rolls', async () => {
    const view = renderCreator(createOpeningDraft('normal'), directory, { target: {
      avatar: 'card.png', characterName: 'Creator', chatId: 'roots', coreVersion: '5.7.0', messageId: 0, swipeId: 0,
    } });
    const ten = view.getByRole('button', { name: ccText('Roll 10') });
    const rng = vi.spyOn(Math, 'random').mockReturnValue(0).mockReturnValueOnce(0.997);
    try { await clickAndRender(ten); } finally { rng.mockRestore(); }
    expect(ten.hasAttribute('disabled')).toBe(true);
    const choices = view.getByRole('combobox', { name: ccText('Choose a spirit root from this roll') }) as HTMLSelectElement;
    expect(choices.value).toContain('时空灵根');
    expect(choices.options).toHaveLength(10);
    fireEvent.change(choices, { target: { value: choices.options[1]!.value } });
    await nextTick();
    expect(choices.value).toContain('金灵根');
    expect(view.getByRole('img', { name: ccText('Rolled {used} of {limit}', { used: 10, limit: 20 }) })).toBeTruthy();
  });

  it('rolls the spirit root inside the character sheet and clears the start issue', async () => {
    const draft = createOpeningDraft('normal');
    draft.protagonist.name = '林青';
    const view = renderCreator(draft);
    const overview = within(view.getByRole('complementary', { name: '林青' }));
    expect(overview.getByText(ccText('spiritRootRollMissing'))).toBeTruthy();
    await clickAndRender(view.getByRole('button', { name: ccText('Roll spirit root') }));
    expect(view.getByRole('button', { name: ccText('Reroll spirit root') })).toBeTruthy();
    expect(overview.queryByText(ccText('spiritRootRollMissing'))).toBeNull();
    expect(view.getByRole('img', { name: ccText('Rolled {used} of {limit}', { used: 1, limit: openingModeRules('normal', DEFAULT_OPENING_CORE_VERSION).spiritRootRolls }) })).toBeTruthy();
  });

  it('reads a candidate in full, picks it, and keeps it with its full text in the chosen area', async () => {
    const view = renderCreator(createOpeningDraft('normal'));
    await clickAndRender(within(view.getByRole('navigation', { name: ccText('Opening setup steps') })).getByRole('button', { name: `02 ${ccText('Training and fortune')}` }));
    await clickAndRender(view.getByRole('button', { name: ccText('Roll fortunes') }));
    const list = within(view.getByRole('list', { name: ccText('Fortune candidates') }));
    const row = list.getAllByRole('button', { expanded: false })[0]!;
    const name = document.getElementById(row.getAttribute('aria-labelledby')!)!.textContent!.trim();
    const description = document.getElementById(row.getAttribute('aria-controls')!)!.textContent!.trim();
    await clickAndRender(row);
    expect(row.getAttribute('aria-expanded')).toBe('true');
    const pickButton = list.getByRole('button', { name: ccText('Select {name}', { name }) });
    await clickAndRender(pickButton);
    expect(pickButton.getAttribute('aria-pressed')).toBe('true');
    const chosen = within(view.getByRole('region', { name: new RegExp(`^${ccText('Chosen fortunes')}`, 'u') }));
    expect(chosen.getByText(description)).toBeTruthy();
    expect(within(view.getByRole('button', { name: ccText('Edit fortunes') })).getByText(name)).toBeTruthy();
    // A reroll keeps the chosen fortune, and the chosen area still removes it.
    await clickAndRender(view.getByRole('button', { name: ccText('Reroll fortunes') }));
    await clickAndRender(chosen.getByRole('button', { name: ccText('Remove {name}', { name }) }));
    expect(chosen.queryByText(description)).toBeNull();
    expect(chosen.getByText(ccText('Not chosen yet. Pick one from the candidates below.'))).toBeTruthy();
  });

  it('pages a free selection of hundreds and finds chosen fortunes without scrolling the pool', async () => {
    const draft = createOpeningDraft('simple');
    draft.random.customSelection = true;
    draft.random.ero = true;
    const view = renderCreator(draft);
    await clickAndRender(within(view.getByRole('navigation', { name: ccText('Opening setup steps') })).getByRole('button', { name: `02 ${ccText('Training and fortune')}` }));
    const pool = () => within(view.getByRole('list', { name: ccText('Original fortunes') }));
    const total = Number(view.getByRole('button', { name: new RegExp(`^${ccText('All')}`, 'u') }).textContent!.replace(/\D/gu, ''));
    expect(total).toBeGreaterThan(100);
    expect(pool().getAllByRole('listitem')).toHaveLength(30);
    await clickAndRender(view.getByRole('button', { name: ccText('Show {count} more', { count: 30 }) }));
    expect(pool().getAllByRole('listitem')).toHaveLength(60);
    const last = pool().getAllByRole('button', { name: new RegExp(`^${ccText('Select {name}', { name: '' })}`, 'u') })[59]!;
    const name = last.getAttribute('aria-label')!.slice(ccText('Select {name}', { name: '' }).length);
    await clickAndRender(last);
    fireEvent.input(view.getByRole('searchbox', { name: ccText('Search original fortunes') }), { target: { value: 'no such fortune' } });
    await nextTick();
    expect(view.getByText(ccText('No matching original fortunes.'))).toBeTruthy();
    fireEvent.input(view.getByRole('searchbox', { name: ccText('Search original fortunes') }), { target: { value: '' } });
    await clickAndRender(view.getByRole('button', { name: new RegExp(`^${ccText('Chosen')}`, 'u') }));
    expect(pool().getAllByRole('listitem')).toHaveLength(1);
    expect(pool().getByRole('button', { name: ccText('Select {name}', { name }) }).getAttribute('aria-pressed')).toBe('true');
    const chosen = within(view.getByRole('region', { name: new RegExp(`^${ccText('Chosen fortunes')}`, 'u') }));
    await clickAndRender(chosen.getByRole('button', { name: ccText('Remove {name}', { name }) }));
    expect(view.getByText(ccText('Nothing chosen yet. Pick as many as you like from the list below.'), { selector: '.cc-empty__text' })).toBeTruthy();
  });

  it('opens a technique row and a companion card to their full text', async () => {
    const draft = createOpeningDraft('simple');
    draft.protagonist.techniques = [{ name: '归元诀', description: '引天地水气入体，周天运转一次可平复心火。' }];
    draft.companions = [{ name: '苏清寒', personality: '外冷内热。', backstory: '青云宗外门弟子。' }];
    const view = renderCreator(draft);
    await clickAndRender(within(view.getByRole('navigation', { name: ccText('Opening setup steps') })).getByRole('button', { name: `02 ${ccText('Training and fortune')}` }));
    const row = view.getByRole('button', { name: /归元诀/u, expanded: false });
    await clickAndRender(row);
    expect(row.getAttribute('aria-expanded')).toBe('true');
    await clickAndRender(within(view.getByRole('navigation', { name: ccText('Opening setup steps') })).getByRole('button', { name: `03 ${ccText('Companions')}` }));
    // The name line opens the card in place; its actions stay on that line.
    const card = view.getByRole('button', { name: '苏清寒', expanded: false });
    await clickAndRender(card);
    expect(card.getAttribute('aria-expanded')).toBe('true');
    expect(view.getByText('青云宗外门弟子。')).toBeTruthy();
    expect(view.getByText(ccText('Backstory'))).toBeTruthy();
  });

  /** A phone-width frame: the overview becomes a sheet opened from the dock. */
  function useNarrowFrame() {
    const original = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      constructor(private readonly callback: ResizeObserverCallback) {}
      observe() { this.callback([{ contentRect: { width: 390 } } as ResizeObserverEntry], this as unknown as ResizeObserver); }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    cleanup.push(() => { globalThis.ResizeObserver = original; });
  }
  it('opens the overview as a sheet from the dock on a narrow frame and returns focus when closed', async () => {
    useNarrowFrame();
    const draft = createOpeningDraft();
    draft.protagonist.name = '林青';
    const view = renderCreator(draft);
    await nextTick();
    expect(view.queryByRole('complementary')).toBeNull();
    const trigger = view.getByRole('button', { name: ccText('Open opening overview') });
    await clickAndRender(trigger);
    const sheet = view.getByRole('dialog', { name: '林青' });
    await nextTick();
    expect(document.activeElement).toBe(within(sheet).getByRole('button', { name: ccText('Close opening overview') }));
    fireEvent.keyDown(sheet, { key: 'Escape' });
    await nextTick(); await nextTick();
    expect(view.queryByRole('dialog', { name: '林青' })).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('closes the sheet from its own edit link and moves focus to the field the link names', async () => {
    useNarrowFrame();
    const view = renderCreator(createOpeningDraft());
    await nextTick();
    await clickAndRender(view.getByRole('button', { name: ccText('Open opening overview') }));
    const sheet = view.getByRole('dialog', { name: ccText('Name not entered') });
    await clickAndRender(within(sheet).getByRole('button', { name: ccText('Complete {section}', { section: ccText('Character and mode') }) }));
    await nextTick();
    expect(view.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(view.getByRole('textbox', { name: new RegExp(`^${ccText('Name')}`, 'u') }));
  });

  it('wraps Tab and Shift+Tab at the edges of the sheet', async () => {
    useNarrowFrame();
    const draft = createOpeningDraft(); draft.protagonist.name = '林青';
    const view = renderCreator(draft);
    await nextTick();
    await clickAndRender(view.getByRole('button', { name: ccText('Open opening overview') }));
    const sheet = within(view.getByRole('dialog', { name: '林青' }));
    const first = sheet.getByRole('button', { name: ccText('Close opening overview') });
    const last = sheet.getAllByRole('button').filter((button) => !(button as HTMLButtonElement).disabled).at(-1)!;
    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it.each([
    ['wide overview', 1], ['wide overview', 0],
    ['narrow dock', 1], ['narrow dock', 0],
    ['overview sheet', 1],
  ] as const)('ignores a repeated Start click in the %s and accepts deliberate Stop (detail %i)', async (surface, detail) => {
    if (surface !== 'wide overview') useNarrowFrame();
    const values = createOpeningDraft(); values.protagonist.name = 'Lin';
    let notify!: Parameters<CharacterCreatorHost['subscribe']>[0];
    let rejectStart!: (error: HostOperationEndedError) => void;
    const start = vi.fn(() => new Promise<void>((_, reject) => {
      rejectStart = reject;
      queueMicrotask(() => notify({ type: 'operation-state', cancellable: true }));
    }));
    const cancel = vi.fn(() => { rejectStart(new HostOperationEndedError('cancelled')); return true; });
    const view = renderCreator(values, directory, {
      target: openingTargetSchema.parse(openingFixture.data.pending.target), initialDraft: { values, step: 3, pending: null },
      start, cancel, subscribe: (listener) => { notify = listener; return () => {}; },
    });
    await nextTick();
    let controls = view;
    if (surface === 'wide overview') controls = within(view.getByRole('complementary'));
    if (surface === 'overview sheet') {
      await clickAndRender(view.getByRole('button', { name: ccText('Open opening overview') }));
      controls = within(view.getByRole('dialog'));
    }
    fireEvent.click(controls.getByRole('button', { name: ccText('Start game') }), { detail: 1 });
    await Promise.resolve();
    await nextTick();
    const starting = controls.getByRole('button', { name: ccText('Starting story…') });
    const stop = controls.getByRole('button', { name: ccText('Stop') });
    expect(view.getAllByRole('button', { name: ccText('Stop'), hidden: true })).toHaveLength(1);
    fireEvent.click(starting, { detail: 2 });
    fireEvent.click(stop, { detail: 2 });
    expect(start).toHaveBeenCalledOnce();
    expect(cancel).not.toHaveBeenCalled();
    expect(starting.hasAttribute('disabled')).toBe(true);

    fireEvent.click(stop, { detail });
    expect(cancel).toHaveBeenCalledOnce();
    await waitFor(() => expect(view.getByRole('button', { name: ccText('Start game') }).hasAttribute('disabled')).toBe(false));
  });

  it.each([
    ['wide overview', 1], ['narrow dock', 0], ['overview sheet', 1],
  ] as const)('ignores the second click after a fast refusal in the %s and allows a deliberate retry', async (surface, retryDetail) => {
    if (surface !== 'wide overview') useNarrowFrame();
    const values = createOpeningDraft(); values.protagonist.name = 'Lin';
    const refusal = 'The initial message cannot be replaced safely. The opening was stopped.';
    const start = vi.fn().mockRejectedValue(new CreatorError(refusal));
    const view = renderCreator(values, directory, {
      target: openingTargetSchema.parse(openingFixture.data.pending.target), initialDraft: { values, step: 3, pending: null }, start,
    });
    await nextTick();
    let controls = view;
    if (surface === 'overview sheet') {
      await clickAndRender(view.getByRole('button', { name: ccText('Open opening overview') }));
      controls = within(view.getByRole('dialog'));
    }
    const name = ccText('Start game');
    fireEvent.click(controls.getByRole('button', { name }), { detail: 1 });
    const error = await view.findByText(ccText(refusal));
    if (surface === 'overview sheet') {
      await waitFor(() => expect(error.closest(':focus')).toBeTruthy());
      expect(view.queryByRole('dialog')).toBeNull();
    }
    const retry = view.getByRole('button', { name });
    expect(retry.hasAttribute('disabled')).toBe(false);
    fireEvent.click(retry, { detail: 2 });
    expect(start).toHaveBeenCalledOnce();
    fireEvent.click(retry, { detail: retryDetail });
    expect(start).toHaveBeenCalledTimes(2);
  });

  it('announces Start progress in the open sheet until a failure takes focus', async () => {
    useNarrowFrame();
    const values = createOpeningDraft(); values.protagonist.name = 'Lin';
    const record = openingPendingSchema.parse({ ...openingFixture.data.pending, layout: 'two-message', values, firstText: null, setupText: 'Lin' });
    let pending: ReturnType<CharacterCreatorHost['pending']> = null;
    let notify!: Parameters<CharacterCreatorHost['subscribe']>[0];
    const refusal = 'The initial message cannot be replaced safely. The opening was stopped.';
    let refuse!: (error: unknown) => void;
    const view = renderCreator(values, directory, {
      target: record.target, initialDraft: { values, step: 3, pending }, pending: () => pending,
      subscribe: (listener) => { notify = listener; return () => {}; },
      start: () => new Promise((_, reject) => { refuse = reject; }),
    });
    await nextTick();
    await clickAndRender(view.getByRole('button', { name: ccText('Open opening overview') }));
    const sheet = within(view.getByRole('dialog'));
    await clickAndRender(sheet.getByRole('button', { name: ccText('Start game') }));
    pending = record; notify({ type: 'pending-changed' });
    notify({ type: 'progress', message: { key: 'Preparing the first story turn.' } });
    notify({ type: 'operation-state', cancellable: true });
    await nextTick();
    expect(sheet.getByRole('status').textContent).toBe(ccText('Preparing the first story turn.'));
    expect(sheet.queryByText(ccText('Complete the unfinished opening above before editing or starting again.'))).toBeNull();
    expect(sheet.getByRole('button', { name: ccText('Starting story…') }).hasAttribute('disabled')).toBe(true);
    expect(sheet.getByRole('button', { name: ccText('Stop') })).toBeTruthy();
    refuse(new CreatorError(refusal));
    const recovery = within(await view.findByRole('region', { name: ccText('The previous opening is incomplete') }));
    await waitFor(() => expect(document.activeElement).toBe(recovery.getByRole('status')));
    expect(recovery.getByRole('status').textContent).toContain(ccText(refusal));
    expect(view.queryByRole('dialog')).toBeNull();
  });

  it('closes the sheet on Escape after a tap outside it has moved focus to the page', async () => {
    useNarrowFrame();
    const view = renderCreator(createOpeningDraft());
    await nextTick();
    const trigger = view.getByRole('button', { name: ccText('Open opening overview') });
    await clickAndRender(trigger);
    expect(view.getByRole('dialog')).toBeTruthy();
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await nextTick(); await nextTick();
    expect(view.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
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
    expect(view.getByTitle(ccText('Draft unavailable'))).toBeTruthy();
    expect(view.getByText('草稿已损坏，请先导出备份再重置。')).toBeTruthy();
    expect(view.getByText('草稿未被修改。')).toBeTruthy();
    await clickAndRender(view.getByText(ccText('Diagnostic details')));
    const details = view.getByLabelText(ccText('Diagnostic details'));
    expect(details.textContent).toContain('Reason: storage.corrupt');
    expect(details.textContent).toContain('cause.1: SyntaxError: Unexpected token n in JSON');
    await clickAndRender(view.getByRole('button', { name: ccText('Copy diagnostics') }));
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledWith(failure.diagnostic);
    expect(view.getByText(ccText('Diagnostics copied.'))).toBeTruthy();
  });
  it('shows a reported defect\'s failure ID without opening the details', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failure = creatorFailureOf(new Error('Unexpected creator state'), 'The operation did not complete. Retry.',
      { operation: 'edit-draft', outcome: 'draft-unchanged' });
    const view = renderCreator(undefined, directory, { initialError: failure });
    const label = view.getByText(ccText('Failure ID'));
    expect(label.nextElementSibling?.textContent).toBe(failure.failureId);
    errors.mockRestore();
  });
  it('shows no failure ID for an expected outcome', () => {
    const view = renderCreator(undefined, directory, { initialError: unreadable() });
    expect(view.queryByText(ccText('Failure ID'))).toBeNull();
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
    await clickAndRender(view.getByRole('button', { name: ccText('Copy diagnostics') }));
    await Promise.resolve(); await nextTick();
    expect(view.getByText('Can’t copy. Select the text instead.')).toBeTruthy();
    expect(view.getByLabelText('Diagnostic details').textContent).toContain('Creator action: load-draft');
    expect(warnings).toHaveBeenCalledWith('Clipboard write failed', expect.objectContaining({ operation: 'copy-creator-diagnostics' }));
  });
});

describe('character creator fixed first turn corrections', () => {
  function pastedFirstTurn() {
    const draft = createOpeningDraft(); draft.protagonist.name = '林青';
    draft.opening = { kind: 'fixed', text: '<p>A traveler reaches the gate.</p>' };
    return draft;
  }
  const quota = () => new OpeningStorageError('quota', 'Browser storage is full. Export the draft before retrying.');
  const corrupt = () => new OpeningStorageError('corrupt', 'The original draft cannot be read. Export it before explicitly resetting it.');

  it('names what Start refuses in a written fixed first turn at the field', async () => {
    const view = renderCreator(pastedFirstTurn());
    await clickAndRender(within(view.getByRole('navigation', { name: ccText('Opening setup steps') })).getByRole('button', { name: `04 ${ccText('Scene and opening')}` }));
    const field = view.getByRole('textbox', { name: ccText('First turn text') });
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(field.getAttribute('aria-describedby')!)?.textContent).toContain(ccText('openingTextHtml'));
  });

  it('moves focus from the overview to the first turn that needs correction', async () => {
    const view = renderCreator(pastedFirstTurn());
    const overview = within(view.getByRole('complementary'));
    await clickAndRender(overview.getByRole('button', { name: ccText('Complete {section}', { section: ccText('Scene and opening') }) }));
    await nextTick();
    expect(document.activeElement).toBe(view.getByRole('textbox', { name: ccText('First turn text') }));
  });

  it('keeps the draft and the recovery dialog open when deletion is cancelled', async () => {
    enableDialogs();
    const host = { target: null, legacyPresets: () => ({ presets: [], warning: null }), rawDraft: () => null, rawLegacyPresets: () => null };
    const reset = vi.fn();
    const close = vi.fn();
    const view = render(SaveDialog, { draft: pastedFirstTurn(), host, disabled: false, hasError: true, onReset: reset, onClose: close });
    await clickAndRender(view.getByRole('button', { name: ccText('Reset draft') }));
    await clickAndRender(view.getByRole('button', { name: ccText('Keep draft') }));
    expect(view.queryByRole('button', { name: ccText('Confirm reset') })).toBeNull();
    expect(reset).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });

  it('names the section and rule to correct when the current configuration cannot be exported', async () => {
    enableDialogs();
    const host = { target: null, legacyPresets: () => ({ presets: [], warning: null }), rawDraft: () => null, rawLegacyPresets: () => null };
    const view = render(SaveDialog, { draft: pastedFirstTurn(), host, disabled: false, hasError: false });
    await clickAndRender(view.getByRole('button', { name: ccText('Export current configuration') }));
    const alert = view.getByRole('alert').textContent;
    expect(alert).toContain(ccText('Scene and opening'));
    expect(alert).toContain(ccText('fixedOpeningFormat'));
  });

  it.each([
    ['one preset', (preset: object) => ({ schemaVersion: 1, data: preset })],
    ['a preset collection', (preset: object) => ({ schemaVersion: 1, data: { presets: [preset] } })],
  ])('names the section and rule that stop %s from being imported', async (_, envelope) => {
    enableDialogs();
    const host = { target: null, legacyPresets: () => ({ presets: [], warning: null }), rawDraft: () => null, rawLegacyPresets: () => null };
    const view = render(SaveDialog, { draft: createOpeningDraft(), host, disabled: false, hasError: false });
    const preset = { entryId: 'entry_00000000-0000-7000-8000-000000000004', displayName: '破损预设', scope: 'partial', values: { opening: pastedFirstTurn().opening } };
    const file = new File([JSON.stringify(envelope(preset))], 'preset.json', { type: 'application/json' });
    fireEvent.change(view.getByLabelText(ccText('Select JSON file')), { target: { files: [file] } });
    const alert = (await view.findByRole('alert')).textContent;
    expect(alert).toContain(ccText('Scene and opening'));
    expect(alert).toContain(ccText('fixedOpeningFormat'));
    expect(alert).not.toContain('traveler');
  });

  it('prefills a preset name the preset contract accepts from a long or unnormalized protagonist name', async () => {
    enableDialogs();
    const files = captureDownloads();
    const host = { target: null, legacyPresets: () => ({ presets: [], warning: null }), rawDraft: () => null, rawLegacyPresets: () => null };
    const values = createOpeningDraft(); values.protagonist.name = ` ${'林'.repeat(254)}e\u0301`;
    const view = render(SaveDialog, { draft: values, host, disabled: false, hasError: false });
    await clickAndRender(view.getByRole('button', { name: ccText('Export current configuration') }));
    expect(view.queryByRole('alert')?.textContent ?? '').toBe('');
    expect(files).toHaveLength(1);
    const preset = JSON.parse(await files[0]!.text()) as { data: { displayName: string; values: { protagonist: { name: string } } } };
    expect(preset.data.displayName.endsWith(ccText('’s opening'))).toBe(true);
    expect(preset.data.values.protagonist.name).toBe(values.protagonist.name.trim());
  });

  /** Files the dialog hands to the browser to download, as Blobs. */
  function captureDownloads() {
    const files: Blob[] = [];
    const { createObjectURL, revokeObjectURL } = URL;
    URL.createObjectURL = (file: Blob) => { files.push(file); return `blob:download-${files.length}`; };
    URL.revokeObjectURL = () => undefined;
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    cleanup.push(() => { URL.createObjectURL = createObjectURL; URL.revokeObjectURL = revokeObjectURL; click.mockRestore(); });
    return files;
  }
  /** A stored draft named 林青, a later unsaved rename to 青禾, and the Save dialog opened over the failed save. */
  async function failSaveAndOpenDialog(failure: () => Error, stored: string | null) {
    enableDialogs();
    const values = createOpeningDraft(); values.protagonist.name = '林青';
    const view = renderCreator(values, directory, {
      target: openingTargetSchema.parse(openingFixture.data.pending.target), initialDraft: { values, step: 0, pending: null },
      saveDraft: () => { throw failure(); }, rawDraft: () => stored, rawLegacyPresets: () => null,
    });
    fireEvent.input(view.getByRole('textbox', { name: new RegExp(`^${ccText('Name')}`, 'u') }), { target: { value: '青禾' } });
    await clickAndRender(within(view.getByRole('banner')).getByRole('button', { name: ccText('Save and import') }));
    return view;
  }
  const unconfirmed = () => new OpeningStorageError('unconfirmed', 'The browser did not confirm that the draft was saved. Export a backup before retrying.');

  it.each([
    ['a refused write', quota, 'The edits on this page are not saved and are not in the draft backup, which holds the copy last saved in this browser. Export the current configuration to keep them.'],
    ['an unconfirmed write', unconfirmed, 'Your latest edits may not be in the draft backup, which holds what this browser last stored for this chat. Export the current configuration to keep them.'],
    ['an unreadable stored draft', corrupt, 'The unreadable draft’s original content is preserved. Export a backup before confirming a reset.'],
  ] as const)('exports the stored draft and says what it holds after %s', async (_, failure, description) => {
    const files = captureDownloads();
    const stored = openingChatDraftCodec.encodeJson({ values: { ...createOpeningDraft(), protagonist: { ...createOpeningDraft().protagonist, name: '林青' } }, step: 0, pending: null });
    const view = await failSaveAndOpenDialog(failure, stored);
    const backup = view.getByRole('button', { name: ccText('Export draft backup') });
    expect(document.getElementById(backup.getAttribute('aria-describedby')!)?.textContent).toContain(ccText(description));
    await clickAndRender(backup);
    expect(await files[0]!.text()).toBe(stored);
  });

  it('offers no draft backup when nothing is stored for the chat', async () => {
    const files = captureDownloads();
    const view = await failSaveAndOpenDialog(quota, null);
    expect(view.queryByRole('button', { name: ccText('Export draft backup') })).toBeNull();
    expect(view.getByText(ccText('Nothing is saved for this chat in this browser yet, so there is no draft backup. Export the current configuration to keep your edits.'))).toBeTruthy();
    expect(files).toEqual([]);
  });
});
