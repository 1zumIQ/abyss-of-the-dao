import { createRoot } from 'react-dom/client';
import { useState } from 'react';
// Real owning components, with synthetic local data and no remote writes.
/* eslint-disable daoyuan-boundaries/path-imports */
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
    <h1>稳定布局反馈 · {kind === 'character' ? '角色创建' : kind === 'dialog' ? '名称输入' : kind === 'stale' ? '异步状态' : '开局预设'}</h1>
    {kind === 'character' ? <CharacterCreateForm /> : kind === 'dialog' ? <PromptDialog open={open} onOpenChange={setOpen} title="修改名称" description="输入角色名称后确认。" label="名称" onConfirm={() => setOpen(false)} validate={(value) => value === '林青' ? null : `名称格式无效，请填写林青。${'完整错误信息用于检查手机换行与可访问阅读。'.repeat(4)}${'longtoken'.repeat(20)}`} /> : kind === 'stale' ? <>
      <Button onClick={() => setStale(!stale)}>模拟刷新失败</Button>
      <WorkshopStaleData active={stale} onRetry={() => setStale(false)}>
        <label htmlFor="retained-name">正在编辑的名称</label>
        <Input id="retained-name" defaultValue="未保存的名称" />
        <Button onClick={() => setSaved(saved + 1)}>保存内容</Button>
        <p role="status">保存次数：{saved}</p>
      </WorkshopStaleData>
    </> : <DraftEditorProvider draftId={draftId} revision={7}>
      <OpeningPresetsWorkspace initial={initial} editable source={{ packageId: 'mod:pub_v1_00000000000000000000000000000000.openings', version: '1.0.0', displayName: '仙缘合集' }} selectedPresetId={first} />
    </DraftEditorProvider>}
  </main>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
