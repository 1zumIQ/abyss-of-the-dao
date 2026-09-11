/** @vitest-environment jsdom */

import type { OpeningPresetContent } from '@daoyuan/catalog/opening/contracts';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopAuthoringOpeningPresetsReadModelV1 } from '@/modules/authoring/domain/editor-read-model';

import { getOpeningPresets } from '../../api/opening-presets';
import { DraftEditorProvider } from '../../state';
import { AutosaveStatus } from '../AutosaveStatus';
import { OpeningPresetsWorkspace } from './OpeningPresetsWorkspace';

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
  fireEvent.click(screen.getByRole('button', { name: '立即保存更改' }));
  await waitFor(() => expect(screen.getByText('已保存')).toBeTruthy());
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

  it('creates a pure preset draft, autosaves its current command and reloads the edited profile', async () => {
    vi.useFakeTimers();
    const mounted = renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: '新建完整开局' }));
    fireEvent.change(screen.getByRole('textbox', { name: '预设名称' }), { target: { value: '山门初遇' } });
    fireEvent.change(screen.getByRole('textbox', { name: '姓名' }), { target: { value: '林青' } });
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
    expect(screen.getByRole('textbox', { name: '姓名' })).toHaveValue('林青');
    expect(within(screen.getByRole('region', { name: '载入效果' })).getByText('林青')).toBeTruthy();
  });

  it('preserves omitted fields separately from explicit empty text', async () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: '新建局部组合' }));
    const profile = within(screen.getByRole('group', { name: '人物资料' }));
    fireEvent.click(profile.getByRole('checkbox', { name: '包含种族' }));
    fireEvent.change(profile.getByRole('textbox', { name: '种族' }), { target: { value: '狐族' } });
    fireEvent.click(profile.getByRole('checkbox', { name: '包含种族' }));
    fireEvent.click(profile.getByRole('checkbox', { name: '包含性别' }));
    fireEvent.click(profile.getByRole('checkbox', { name: '包含身份' }));
    fireEvent.change(profile.getByRole('textbox', { name: '身份' }), { target: { value: '山门散修' } });
    await save();
    const preset = persisted.openingPresets[persisted.openingPresetOrder[0]!]!;
    expect(preset.values.protagonist).toEqual({ gender: '', identity: '山门散修' });
    expect(preset.values).not.toHaveProperty('mode');
    expect(profile.getByRole('textbox', { name: '种族' })).toBeDisabled();
  });

  it('edits complete business items and opening text without executing markup', async () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: '新建完整开局' }));
    expand('功法与气运');
    fireEvent.click(screen.getByRole('button', { name: '添加功法' }));
    fireEvent.change(screen.getByRole('textbox', { name: '功法 1 名称' }), { target: { value: '归元诀' } });
    fireEvent.click(screen.getByRole('checkbox', { name: '包含功法 1 熟练度' }));
    fireEvent.click(screen.getByRole('button', { name: '添加气运' }));
    fireEvent.change(screen.getByRole('textbox', { name: '气运 1 名称' }), { target: { value: '天生剑骨' } });
    expand('同行道侣');
    fireEvent.click(screen.getByRole('button', { name: '添加道侣' }));
    const companion = screen.getByRole('region', { name: '道侣 1' });
    fireEvent.change(within(companion).getByRole('textbox', { name: '姓名' }), { target: { value: '阿离' } });
    fireEvent.change(within(companion).getByRole('textbox', { name: '衣着' }), { target: { value: '青衫' } });
    expand('情景与开场');
    fireEvent.click(screen.getByRole('checkbox', { name: '包含开场' }));
    fireEvent.change(screen.getByRole('textbox', { name: '情景描述' }), { target: { value: '<script>danger()</script> 你来到山门前。' } });
    expect(within(screen.getByRole('region', { name: '载入效果' })).getByText(/<script>danger/u)).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: '开场方式' }), { target: { value: 'fixed' } });
    expect(screen.getByText(/固定开场须为普通文字/u)).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: '开场正文' }), { target: { value: '**暮色渐深**，你来到山门前。' } });
    await save();

    const preset = persisted.openingPresets[persisted.openingPresetOrder[0]!]!;
    expect(preset.values.protagonist?.techniques).toEqual([{ name: '归元诀', description: '', proficiency: 0 }]);
    expect(preset.values.protagonist?.fortunes).toEqual([{ name: '天生剑骨', description: '' }]);
    expect(preset.values.companions).toEqual([{ name: '阿离', clothing: '青衫' }]);
    expect(preset.values.opening).toEqual({ kind: 'fixed', text: '**暮色渐深**，你来到山门前。' });
    expect(within(screen.getByRole('region', { name: '载入效果' })).getByText(/\*\*暮色渐深\*\*/u)).toBeTruthy();
  });

  it('copies an independent preset and saves ordering and deletion together', async () => {
    const initial = { ...empty, openingPresetOrder: [firstId, secondId], openingPresets: {
      [firstId]: { displayName: '青丘', scope: 'complete', values: { mode: 'simple', protagonist: { name: '林青' } } },
      [secondId]: { displayName: '山门', scope: 'partial', values: { protagonist: { race: '狐族' } } },
    } } satisfies WorkshopAuthoringOpeningPresetsReadModelV1;
    persisted = structuredClone(initial);
    renderWorkspace(initial);
    fireEvent.click(screen.getByRole('button', { name: '复制预设' }));
    fireEvent.change(screen.getByRole('textbox', { name: '姓名' }), { target: { value: '林白' } });
    fireEvent.click(screen.getByRole('button', { name: '下移预设 青丘 副本' }));
    expect(screen.getByRole('status', { name: '开局预设操作' })).toHaveTextContent('已完成');
    expect(screen.getByRole('button', { name: '查看开局预设操作反馈' })).toBeEnabled();
    await save();
    const copiedId = persisted.openingPresetOrder[2]!;
    expect(persisted.openingPresetOrder).toEqual([firstId, secondId, copiedId]);
    expect(persisted.openingPresets[firstId]?.values.protagonist?.name).toBe('林青');
    expect(persisted.openingPresets[copiedId]?.values.protagonist?.name).toBe('林白');

    fireEvent.click(screen.getByRole('button', { name: '删除预设' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '删除预设' }));
    await save();
    expect(persisted.openingPresetOrder).toEqual([firstId, secondId]);
    expect(persisted.openingPresets).not.toHaveProperty(copiedId);
  });

  it('retains local edits when saving encounters a revision conflict', async () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: '新建完整开局' }));
    fireEvent.change(screen.getByRole('textbox', { name: '姓名' }), { target: { value: '尚未提交的人物' } });
    rejectSave = true;
    fireEvent.click(screen.getByRole('button', { name: '立即保存更改' }));
    fireEvent.click(await screen.findByRole('button', { name: '查看开局预设操作错误' }));
    expect(await screen.findByRole('dialog', { name: '开局预设操作错误' })).toHaveTextContent(/草稿已在其它页面更新/u);
    expect(screen.getByRole('textbox', { name: '姓名' })).toHaveValue('尚未提交的人物');
    expect(persisted.openingPresetOrder).toEqual([]);
  });

  it('keeps a frozen preset inspectable while disabling mutations', () => {
    const initial = { ...empty, openingPresetOrder: [firstId], openingPresets: { [firstId]: { displayName: '青丘', scope: 'complete', values: { mode: 'simple', protagonist: { name: '林青' } } } } } satisfies WorkshopAuthoringOpeningPresetsReadModelV1;
    renderWorkspace(initial, false);
    expect(screen.getByRole('textbox', { name: '姓名' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '复制预设' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '新建完整开局' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /青丘.*完整开局/u })).toBeEnabled();
    expect(within(screen.getByRole('region', { name: '载入效果' })).getByText('林青')).toBeTruthy();
  });
});
