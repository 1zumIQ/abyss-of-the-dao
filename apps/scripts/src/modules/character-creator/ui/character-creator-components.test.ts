import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp, nextTick, type Component } from 'vue';
import { fireEvent, within } from '@testing-library/react';
import type { OpeningDirectoryV1 } from '@daoyuan/catalog/opening/directory';
import PresetGallery from './PresetGallery.vue';
import AtomicPicker from './AtomicPicker.vue';
import NamedItemEditor from './NamedItemEditor.vue';
import ConflictDialog from './ConflictDialog.vue';

const cleanup: (() => void)[] = [];
afterEach(() => cleanup.splice(0).reverse().forEach((dispose) => dispose()));
function render(component: Component, props: Record<string, unknown>) {
  const container = document.createElement('div'); document.body.append(container);
  const app = createApp(component, props); app.mount(container);
  cleanup.push(() => { app.unmount(); container.remove(); });
  return within(container);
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
    expect(view.getByText(/共 2 份预设/)).toBeTruthy();
    fireEvent.input(view.getByRole('searchbox', { name: '搜索预设、人物或来源 MOD' }), { target: { value: '林青' } }); await nextTick();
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
    expect(view.getByText(/当前模式须抽取灵根/)).toBeTruthy();
    fireEvent.click(view.getByRole('button', { name: /选用水灵根，来自海潮集/ }));
    expect(select).toHaveBeenCalledWith('protagonist.spiritRoot', '水灵根');
  });

  it('validates a named business item before adding and retains zero proficiency', async () => {
    const save = vi.fn();
    const view = render(NamedItemEditor, { kind: 'technique', onSave: save });
    fireEvent.click(view.getByRole('button', { name: '添加设定' })); await nextTick();
    expect(view.getByRole('alert').textContent).toContain('请填写名称'); expect(save).not.toHaveBeenCalled();
    fireEvent.input(view.getByLabelText(/功法名称/), { target: { value: '归元诀' } });
    fireEvent.input(view.getByLabelText('功法说明'), { target: { value: '凝气归元。' } });
    fireEvent.input(view.getByLabelText('熟练度（%）'), { target: { value: '0' } });
    fireEvent.click(view.getByRole('button', { name: '添加设定' })); await nextTick();
    expect(save).toHaveBeenCalledWith({ name: '归元诀', description: '凝气归元。', proficiency: 0 });
  });

  it('defaults every conflict to keeping current and commits explicit replacements together', async () => {
    const originalShow = HTMLDialogElement.prototype.showModal;
    const originalClose = HTMLDialogElement.prototype.close;
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    cleanup.push(() => { HTMLDialogElement.prototype.showModal = originalShow; HTMLDialogElement.prototype.close = originalClose; });
    const confirm = vi.fn();
    const view = render(ConflictDialog, { conflicts: [
      { id: 'fortune:剑骨', field: 'protagonist.fortunes', name: '剑骨', existing: { name: '剑骨', description: '原效果' }, incoming: { name: '剑骨', description: '新效果' } },
      { id: 'companion:青枝', field: 'companions', name: '青枝', existing: { name: '青枝' }, incoming: { name: '青枝', race: '狐族' } },
    ], onConfirm: confirm });
    const keeps = view.getAllByRole('radio', { name: '保留当前' });
    expect(keeps.every((input) => (input as HTMLInputElement).checked)).toBe(true);
    fireEvent.click(view.getAllByRole('radio', { name: '整项替换' })[1]!); await nextTick();
    fireEvent.click(view.getByRole('button', { name: '应用选择' }));
    expect(confirm).toHaveBeenCalledWith({ 'fortune:剑骨': 'keep', 'companion:青枝': 'replace' });
  });
});
