'use client';

import { OPENING_PRESETS_PER_PACKAGE, type OpeningPresetContent } from '@daoyuan/catalog/opening/contracts';
import type { DirectorySource } from '@daoyuan/catalog/opening/directory';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { FeedbackStatus } from '@daoyuan/ui/feedback';
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { v7 as uuidV7 } from 'uuid';

import type { WorkshopAuthoringOpeningPresetsReadModelV1 } from '@/modules/authoring/domain/editor-read-model';
import { WORKSHOP_IMAGE_NAME_MAX_LENGTH } from '@/modules/content/domain';
import { WorkshopHelpHint } from '@/modules/shell/ui/WorkshopHelpHint';

import { getOpeningPresets, saveOpeningPresets, type OpeningPresetsValue } from '../../api/opening-presets';
import { ConfirmDialog } from '../../components/confirm-dialog';
import { moveByOffset } from '../../components/sortable-list';
import { useAutosave, useDraftSection } from '../../state';
import { useDraftWebMcpStructuralAnchor } from '../../webmcp/DraftWebMcpProvider';
import { OpeningPresetForm } from './OpeningPresetForm';
import { OpeningPresetPreview } from './OpeningPresetPreview';

import './opening-presets.css';

function presetCollection(read: WorkshopAuthoringOpeningPresetsReadModelV1): OpeningPresetsValue {
  return { openingPresets: read.openingPresets, openingPresetOrder: read.openingPresetOrder };
}

export interface OpeningPresetsWorkspaceProps {
  initial: WorkshopAuthoringOpeningPresetsReadModelV1;
  editable: boolean;
  source: DirectorySource;
  selectedPresetId?: string | null;
  focusPointer?: string | null;
}

export function OpeningPresetsWorkspace({ initial, editable, source, selectedPresetId = null, focusPointer = null }: OpeningPresetsWorkspaceProps) {
  const adapter = useMemo(() => ({
    load: async () => {
      const read = await getOpeningPresets(initial.draftId);
      return { revision: read.revision, value: presetCollection(read) };
    },
    save: (value: OpeningPresetsValue, expectedRevision: number) => saveOpeningPresets(initial.draftId, expectedRevision, value),
  }), [initial.draftId]);
  const controller = useDraftSection<OpeningPresetsValue>('opening-presets', { revision: initial.revision, value: presetCollection(initial) }, adapter);
  useAutosave(controller);
  useDraftWebMcpStructuralAnchor('opening-presets');
  const collection = controller.snapshot.value;
  const [selection, setSelection] = useState({ origin: selectedPresetId, entryId: selectedPresetId });
  const [deleteOpen, setDeleteOpen] = useState(false);
  const createButton = useRef<HTMLButtonElement>(null);
  const [notice, setNotice] = useState('');
  const selectionId = selection.origin === selectedPresetId ? selection.entryId : selectedPresetId;
  const selectedId = selectionId && Object.hasOwn(collection.openingPresets, selectionId)
    ? selectionId : collection.openingPresetOrder[0] ?? null;
  const selected = selectedId ? collection.openingPresets[selectedId] : undefined;
  const atLimit = collection.openingPresetOrder.length >= OPENING_PRESETS_PER_PACKAGE;

  function select(entryId: string | null) {
    setSelection({ origin: selectedPresetId, entryId });
    const url = new URL(window.location.href);
    if (entryId) url.searchParams.set('preset', entryId);
    else url.searchParams.delete('preset');
    url.searchParams.delete('focus');
    window.history.replaceState(window.history.state, '', url);
  }

  function add(scope: OpeningPresetContent['scope']) {
    if (atLimit || !editable) return;
    const entryId = `entry_${uuidV7()}`;
    const content: OpeningPresetContent = scope === 'complete'
      ? { displayName: '新的完整开局', scope, values: { mode: 'simple', protagonist: { name: '新角色' } } }
      : { displayName: '新的局部组合', scope, values: {} };
    controller.update({ openingPresets: { ...collection.openingPresets, [entryId]: content }, openingPresetOrder: [...collection.openingPresetOrder, entryId] });
    select(entryId);
    setNotice(scope === 'complete' ? '已创建完整开局。' : '已创建局部组合，请勾选要分享的字段。');
  }

  function duplicate() {
    if (!selected || !selectedId || atLimit || !editable) return;
    const entryId = `entry_${uuidV7()}`;
    const content = structuredClone(selected);
    content.displayName = `${content.displayName.slice(0, WORKSHOP_IMAGE_NAME_MAX_LENGTH - 3).replace(/[\uD800-\uDBFF]$/u, '')} 副本`;
    const order = [...collection.openingPresetOrder];
    order.splice(order.indexOf(selectedId) + 1, 0, entryId);
    controller.update({ openingPresets: { ...collection.openingPresets, [entryId]: content }, openingPresetOrder: order });
    select(entryId);
    setNotice('已复制预设，可独立编辑。');
  }

  function remove() {
    if (!selectedId || !editable) return;
    const openingPresets = { ...collection.openingPresets };
    delete openingPresets[selectedId];
    const openingPresetOrder = collection.openingPresetOrder.filter((id) => id !== selectedId);
    controller.update({ openingPresets, openingPresetOrder });
    select(openingPresetOrder[0] ?? null);
    setDeleteOpen(false);
    setNotice('已删除预设。');
  }

  function move(entryId: string, direction: -1 | 1) {
    const order = moveByOffset(collection.openingPresetOrder, entryId, direction);
    if (order) {
      controller.update({ ...collection, openingPresetOrder: [...order] });
      setNotice('已调整预设顺序。');
    }
  }

  return (
    <section className="c-opening-workspace" aria-labelledby="opening-presets-title">
      <header className="c-opening-workspace__head">
        <div className="c-opening-workspace__title-row">
          <h2 id="opening-presets-title">开局预设</h2>
          <WorkshopHelpHint label="开局预设">
            完整开局包含人物设定和开场；局部组合只分享选中的设定。作品可以只包含开局预设。
          </WorkshopHelpHint>
        </div>
        <span className="c-opening-workspace__count">{collection.openingPresetOrder.length} / {OPENING_PRESETS_PER_PACKAGE} 份</span>
      </header>
      <div className="c-opening-workspace__create">
        <Button ref={createButton} type="button" disabled={!editable || atLimit} onClick={() => add('complete')}><Plus aria-hidden="true" data-icon="inline-start" />新建完整开局</Button>
        <Button type="button" variant="outline" disabled={!editable || atLimit} onClick={() => add('partial')}>新建局部组合</Button>
        <FeedbackStatus
          className="c-opening-workspace__feedback"
          label="开局预设操作"
          message={controller.snapshot.message || (atLimit ? '已达到每个作品的预设数量上限。' : notice)}
          summary={controller.snapshot.message ? '保存失败' : atLimit ? '已达上限' : '已完成'}
          tone={controller.snapshot.message ? 'error' : atLimit ? 'info' : 'success'}
        />
      </div>

      {collection.openingPresetOrder.length === 0 ? (
        <div className="c-opening-empty c-panel"><h3>尚未创建开局预设</h3></div>
      ) : (
        <>
          <ol className="c-opening-list" aria-label="预设顺序">
            {collection.openingPresetOrder.map((entryId, index) => {
              const content = collection.openingPresets[entryId]!;
              return (
                <li key={entryId} className="c-opening-list__item">
                  <button type="button" className="c-opening-list__select" aria-pressed={selectedId === entryId} onClick={() => select(entryId)}>
                    <span className="c-opening-list__ordinal">{String(index + 1).padStart(2, '0')}</span>
                    <strong>{content.displayName || '未命名预设'}</strong>
                    <Badge variant="outline">{content.scope === 'complete' ? '完整开局' : '局部组合'}</Badge>
                  </button>
                  <div className="c-opening-list__actions">
                    <Button type="button" variant="ghost" size="icon-sm" disabled={!editable || index === 0} aria-label={`上移预设 ${content.displayName}`} onClick={() => move(entryId, -1)}><ArrowUp aria-hidden="true" /></Button>
                    <Button type="button" variant="ghost" size="icon-sm" disabled={!editable || index === collection.openingPresetOrder.length - 1} aria-label={`下移预设 ${content.displayName}`} onClick={() => move(entryId, 1)}><ArrowDown aria-hidden="true" /></Button>
                  </div>
                </li>
              );
            })}
          </ol>
          {selected && selectedId ? (
            <>
              <div className="c-opening-workspace__actions">
                <Button type="button" variant="outline" size="sm" disabled={!editable || atLimit} onClick={duplicate}><Copy aria-hidden="true" data-icon="inline-start" />复制预设</Button>
                <Button type="button" variant="ghost" size="sm" disabled={!editable} onClick={() => setDeleteOpen(true)}><Trash2 aria-hidden="true" data-icon="inline-start" />删除预设</Button>
              </div>
              <div className="c-opening-workspace__body">
                <OpeningPresetForm key={selectedId} entryId={selectedId} value={selected} disabled={!editable} focusPointer={selectionId === selectedPresetId ? focusPointer : null} onChange={(content) => controller.update({ ...collection, openingPresets: { ...collection.openingPresets, [selectedId]: content } })} />
                <OpeningPresetPreview key={`preview-${selectedId}`} entryId={selectedId} value={selected} source={source} />
              </div>
            </>
          ) : null}
        </>
      )}
      <ConfirmDialog open={deleteOpen} onOpenChange={setDeleteOpen} title="删除这份预设？" description={`“${selected?.displayName ?? '这份预设'}”会从当前草稿移除。`} confirmLabel="删除预设" destructive onConfirm={remove} onCloseAutoFocus={(event) => {
        event.preventDefault();
        createButton.current?.focus();
      }} />
    </section>
  );
}
