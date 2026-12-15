'use client';
import { codePointLength, truncateCodePoints } from '@daoyuan/schema/text';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import {
  OPENING_PRESETS_PER_PACKAGE,
  type OpeningPresetContent,
} from '@daoyuan/domain/opening/contracts';
import { IMAGE_NAME_MAX_LENGTH } from '@daoyuan/content/images/limits';
import type { DirectorySource } from '@daoyuan/domain/opening/directory';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { FeedbackStatus } from '@daoyuan/ui/feedback';
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { v7 as uuidV7 } from 'uuid';

import type { WorkshopAuthoringOpeningPresetsReadModelV1 } from '@daoyuan/editor/authoring/domain';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { SectionHead } from '@daoyuan/ui/section-head';

import { getOpeningPresets, saveOpeningPresets, type OpeningPresetsValue } from '../../api/opening-presets';
import { ConfirmDialog } from '@daoyuan/workshop-client/shell/ConfirmDialog';
import { moveByOffset } from '@daoyuan/editor/ui/components/sortable-list';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { presentDraftSaveMessage } from '../../failures';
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
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const adapter = useMemo(() => ({
    load: () => runPromise(Effect.gen(function* () {
      const read = yield* awaitPort(getOpeningPresets(initial.draftId));
      return { revision: read.revision, value: presetCollection(read) };
    })),
    save: (value: OpeningPresetsValue, expectedRevision: number) => saveOpeningPresets(initial.draftId, expectedRevision, value),
  }), [initial.draftId]);
  const controller = useDraftSection<OpeningPresetsValue>('opening-presets', { revision: initial.revision, value: presetCollection(initial) }, adapter);
  useAutosave(controller);
  useDraftWebMcpStructuralAnchor('opening-presets');
  const collection = controller.snapshot.value;
  const [selection, setSelection] = useState({ origin: selectedPresetId, entryId: selectedPresetId });
  const [deleteOpen, setDeleteOpen] = useState(false);
  const createButton = useRef<HTMLButtonElement>(null);
  const [notice, setNotice] = useState<keyof typeof messages.en | null>(null);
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
      ? { displayName: translateCopy("openingpresetsworkspace.newCompleteOpening"), scope, values: { mode: 'simple', protagonist: { name: translateCopy("openingpresetsworkspace.newCharacter") } } }
      : { displayName: translateCopy("openingpresetsworkspace.newPartialCombination"), scope, values: {} };
    controller.update({ openingPresets: { ...collection.openingPresets, [entryId]: content }, openingPresetOrder: [...collection.openingPresetOrder, entryId] });
    select(entryId);
    setNotice(scope === 'complete' ? "openingpresetsworkspace.completeOpeningCreated" : "openingpresetsworkspace.partialCombinationCreatedSelectTheFieldsToShare");
  }

  function duplicate() {
    if (!selected || !selectedId || atLimit || !editable) return;
    const entryId = `entry_${uuidV7()}`;
    const content = structuredClone(selected);
    const suffixLength = codePointLength(translateCopy("openingpresetsworkspace.copy", { value1: '' }));
    content.displayName = translateCopy("openingpresetsworkspace.copy", { value1: truncateCodePoints(content.displayName, IMAGE_NAME_MAX_LENGTH - suffixLength) });
    const order = [...collection.openingPresetOrder];
    order.splice(order.indexOf(selectedId) + 1, 0, entryId);
    controller.update({ openingPresets: { ...collection.openingPresets, [entryId]: content }, openingPresetOrder: order });
    select(entryId);
    setNotice("openingpresetsworkspace.presetCopiedYouCanEditItIndependently");
  }

  function remove() {
    if (!selectedId || !editable) return;
    const openingPresets = { ...collection.openingPresets };
    delete openingPresets[selectedId];
    const openingPresetOrder = collection.openingPresetOrder.filter((id) => id !== selectedId);
    controller.update({ openingPresets, openingPresetOrder });
    select(openingPresetOrder[0] ?? null);
    setDeleteOpen(false);
    setNotice("openingpresetsworkspace.presetDeleted");
  }

  function move(entryId: string, direction: -1 | 1) {
    const order = moveByOffset(collection.openingPresetOrder, entryId, direction);
    if (order) {
      controller.update({ ...collection, openingPresetOrder: [...order] });
      setNotice("openingpresetsworkspace.presetOrderUpdated");
    }
  }

  return (
    <section className="c-ed-section c-opening-workspace" aria-labelledby="opening-presets-title">
      <SectionHead
        headingId="opening-presets-title"
        title={translateCopy("openingpresetsworkspace.openingPresets")}
        titleExtras={(
          <HelpHint label={translateCopy("openingpresetsworkspace.openingPresets")}>
            {translateCopy("openingpresetsworkspace.completeOpeningsContainCharacterSettingsAndOpeningContentPartial")}</HelpHint>
        )}
        actions={<span className="c-opening-workspace__count">{collection.openingPresetOrder.length} / {OPENING_PRESETS_PER_PACKAGE} {translateCopy("openingpresetsworkspace.presets")}</span>}
      />
      <div className="c-opening-workspace__create">
        <Button ref={createButton} type="button" disabled={!editable || atLimit} onClick={() => add('complete')}><Plus aria-hidden="true" data-icon="inline-start" />{translateCopy("openingpresetsworkspace.createCompleteOpening")}</Button>
        <Button type="button" variant="outline" disabled={!editable || atLimit} onClick={() => add('partial')}>{translateCopy("openingpresetsworkspace.createPartialCombination")}</Button>
        <FeedbackStatus
          className="c-opening-workspace__feedback"
          label={translateCopy("openingpresetsworkspace.openingPresetActions")}
          message={presentDraftSaveMessage(controller.snapshot.message, locale) || (atLimit ? translateCopy("openingpresetsworkspace.thePresetLimitForThisWorkHasBeenReached") : notice ? translateCopy(notice) : '')}
          summary={controller.snapshot.message ? translateCopy("openingpresetsworkspace.saveFailed") : atLimit ? translateCopy("openingpresetsworkspace.limitReached") : translateCopy("openingpresetsworkspace.completed")}
          tone={controller.snapshot.message ? 'error' : atLimit ? 'info' : 'success'}
        />
      </div>

      {collection.openingPresetOrder.length === 0 ? (
        <div className="c-opening-empty c-panel"><h3>{translateCopy("openingpresetsworkspace.noOpeningPresetsYet")}</h3></div>
      ) : (
        <>
          <ol className="c-opening-list" aria-label={translateCopy("openingpresetsworkspace.presetOrder")}>
            {collection.openingPresetOrder.map((entryId, index) => {
              const content = collection.openingPresets[entryId]!;
              return (
                <li key={entryId} className="c-opening-list__item">
                  <button type="button" className="c-opening-list__select" aria-pressed={selectedId === entryId} onClick={() => select(entryId)}>
                    <span className="c-opening-list__ordinal">{String(index + 1).padStart(2, '0')}</span>
                    <strong>{content.displayName || translateCopy("openingpresetsworkspace.untitledPreset")}</strong>
                    <Badge variant="outline">{content.scope === 'complete' ? translateCopy("openingpresetsworkspace.completeOpening") : translateCopy("openingpresetsworkspace.partialCombination")}</Badge>
                  </button>
                  <div className="c-opening-list__actions">
                    <Button type="button" variant="ghost" size="icon-sm" disabled={!editable || index === 0} aria-label={translateCopy("openingpresetsworkspace.movePresetUp", { value1: String(content.displayName) })} onClick={() => move(entryId, -1)}><ArrowUp aria-hidden="true" /></Button>
                    <Button type="button" variant="ghost" size="icon-sm" disabled={!editable || index === collection.openingPresetOrder.length - 1} aria-label={translateCopy("openingpresetsworkspace.movePresetDown", { value1: String(content.displayName) })} onClick={() => move(entryId, 1)}><ArrowDown aria-hidden="true" /></Button>
                  </div>
                </li>
              );
            })}
          </ol>
          {selected && selectedId ? (
            <>
              <div className="c-opening-workspace__actions">
                <Button type="button" variant="outline" size="sm" disabled={!editable || atLimit} onClick={duplicate}><Copy aria-hidden="true" data-icon="inline-start" />{translateCopy("openingpresetsworkspace.copyPreset")}</Button>
                <Button type="button" variant="ghost" size="sm" disabled={!editable} onClick={() => setDeleteOpen(true)}><Trash2 aria-hidden="true" data-icon="inline-start" />{translateCopy("openingpresetsworkspace.deletePreset")}</Button>
              </div>
              <div className="c-opening-workspace__body">
                <OpeningPresetForm key={selectedId} entryId={selectedId} value={selected} disabled={!editable} focusPointer={selectionId === selectedPresetId ? focusPointer : null} onChange={(content) => controller.update({ ...collection, openingPresets: { ...collection.openingPresets, [selectedId]: content } })} />
                <OpeningPresetPreview key={`preview-${selectedId}`} entryId={selectedId} value={selected} source={source} />
              </div>
            </>
          ) : null}
        </>
      )}
      <ConfirmDialog open={deleteOpen} onOpenChange={setDeleteOpen} title={translateCopy("openingpresetsworkspace.deleteThisPreset")} description={translateCopy("openingpresetsworkspace.willBeRemovedFromTheCurrentDraft", { value1: String(selected?.displayName ?? translateCopy('preset.thisPreset')) })} confirmLabel={translateCopy("openingpresetsworkspace.deletePreset")} destructive onConfirm={remove} onCloseAutoFocus={(event) => {
        event.preventDefault();
        createButton.current?.focus();
      }} />
    </section>
  );
}
