'use client';
import { codePointLength, truncateCodePoints } from '@daoyuan/schema/text';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import {
  OPENING_PRESETS_PER_PACKAGE,
  type Mode,
  type OpeningPresetContent,
} from '@daoyuan/domain/opening/contracts';
import { IMAGE_NAME_MAX_LENGTH } from '@daoyuan/content/images/limits';
import type { DirectorySource } from '@daoyuan/domain/opening/directory';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { SectionHead } from '@daoyuan/ui/section-head';
import { TooltipProvider } from '@daoyuan/ui/tooltip';
import { ChevronLeft, Copy, Trash2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { v7 as uuidV7 } from 'uuid';

import type { WorkshopAuthoringOpeningPresetsReadModelV1 } from '@daoyuan/editor/authoring/domain';

import { quickCharacterEntry } from '@daoyuan/editor/domain/kinds';

import { getEntryList } from '../../api/entries';
import { getOpeningPresets, saveOpeningPresets, type OpeningPresetsValue } from '../../api/opening-presets';
import { ConfirmDialog } from '@daoyuan/workshop-client/shell/ConfirmDialog';
import { moveByOffset } from '@daoyuan/editor/ui/components/sortable-list';
import * as Effect from 'effect/Effect';
import { fork, runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { presentDraftSaveMessage } from '../../failures';
import { useAutosave, useDraftSection } from '../../state';
import { useDraftWebMcpStructuralAnchor } from '../../webmcp/DraftWebMcpProvider';
import type { CompanionSource } from './OpeningListFields';
import { OpeningPresetForm } from './OpeningPresetForm';
import { OpeningPresetList } from './OpeningPresetList';
import { OpeningPresetPreview, OpeningPresetPreviewCard } from './OpeningPresetPreview';
import { messages } from './messages';
import { Tip } from './opening-ui';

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
  // On a phone the list and the editor take turns; a deep link into a field opens the editor.
  const [phoneView, setPhoneView] = useState<'list' | 'detail'>(focusPointer ? 'detail' : 'list');
  const [previewMode, setPreviewMode] = useState<Mode>('simple');
  const [entryNames, setEntryNames] = useState<readonly string[] | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const [notice, setNotice] = useState<keyof typeof messages.en | null>(null);
  const selectionId = selection.origin === selectedPresetId ? selection.entryId : selectedPresetId;
  const selectedId = selectionId && Object.hasOwn(collection.openingPresets, selectionId)
    ? selectionId : collection.openingPresetOrder[0] ?? null;
  const selected = selectedId ? collection.openingPresets[selectedId] : undefined;
  const atLimit = collection.openingPresetOrder.length >= OPENING_PRESETS_PER_PACKAGE;
  const otherCompanions = useMemo<CompanionSource[]>(() => collection.openingPresetOrder
    .filter((entryId) => entryId !== selectedId)
    .flatMap((entryId) => {
      const preset = collection.openingPresets[entryId]!;
      return (preset.values.companions ?? []).map((companion) => ({
        companion,
        sub: [translateCopy('companion.fromPresetHint', { value1: preset.displayName }), companion.realm, companion.race].filter(Boolean).join(' · '),
      }));
    }), [collection, selectedId, translateCopy]);

  function select(entryId: string | null) {
    setSelection({ origin: selectedPresetId, entryId });
    const url = new URL(window.location.href);
    if (entryId) url.searchParams.set('preset', entryId);
    else url.searchParams.delete('preset');
    url.searchParams.delete('focus');
    window.history.replaceState(window.history.state, '', url);
  }

  function open(entryId: string) {
    select(entryId);
    setPhoneView('detail');
  }

  function add(scope: OpeningPresetContent['scope']) {
    if (atLimit || !editable) return;
    const entryId = `entry_${uuidV7()}`;
    const content: OpeningPresetContent = scope === 'complete'
      ? { displayName: translateCopy('openingpresetsworkspace.newCompleteOpening'), scope, values: { mode: 'simple', protagonist: { name: translateCopy('openingpresetsworkspace.newCharacter') } } }
      : { displayName: translateCopy('openingpresetsworkspace.newPartialCombination'), scope, values: {} };
    controller.update({ openingPresets: { ...collection.openingPresets, [entryId]: content }, openingPresetOrder: [...collection.openingPresetOrder, entryId] });
    open(entryId);
    setNotice(scope === 'complete' ? 'openingpresetsworkspace.completeOpeningCreated' : 'openingpresetsworkspace.partialCombinationCreatedSelectTheFieldsToShare');
  }

  function duplicate() {
    if (!selected || !selectedId || atLimit || !editable) return;
    const entryId = `entry_${uuidV7()}`;
    const content = structuredClone(selected);
    const suffixLength = codePointLength(translateCopy('openingpresetsworkspace.copy', { value1: '' }));
    content.displayName = translateCopy('openingpresetsworkspace.copy', { value1: truncateCodePoints(content.displayName, IMAGE_NAME_MAX_LENGTH - suffixLength) });
    const order = [...collection.openingPresetOrder];
    order.splice(order.indexOf(selectedId) + 1, 0, entryId);
    controller.update({ openingPresets: { ...collection.openingPresets, [entryId]: content }, openingPresetOrder: order });
    select(entryId);
    setNotice('openingpresetsworkspace.presetCopiedYouCanEditItIndependently');
  }

  function remove() {
    if (!selectedId || !editable) return;
    const openingPresets = { ...collection.openingPresets };
    delete openingPresets[selectedId];
    const openingPresetOrder = collection.openingPresetOrder.filter((id) => id !== selectedId);
    controller.update({ openingPresets, openingPresetOrder });
    select(openingPresetOrder[0] ?? null);
    setDeleteOpen(false);
    setNotice('openingpresetsworkspace.presetDeleted');
  }

  function move(entryId: string, direction: -1 | 1) {
    const order = moveByOffset(collection.openingPresetOrder, entryId, direction);
    if (order) {
      controller.update({ ...collection, openingPresetOrder: [...order] });
      setNotice('openingpresetsworkspace.presetOrderUpdated');
    }
  }

  /** Character entries for the companion menu. Without them the menu still offers a blank companion and copies. */
  function loadEntryNames() {
    fork(Effect.gen(function* () {
      const list = yield* awaitPort(getEntryList(initial.draftId));
      return list.entries.flatMap((entry) => quickCharacterEntry(entry)?.label ?? []);
    }).pipe(
      Effect.catchCause(() => Effect.succeed<string[]>([])),
      Effect.flatMap((names) => Effect.sync(() => setEntryNames(names))),
    ));
  }

  const saveMessage = presentDraftSaveMessage(controller.snapshot.message, locale);
  const feedback = saveMessage || (atLimit ? translateCopy('openingpresetsworkspace.thePresetLimitForThisWorkHasBeenReached') : notice ? translateCopy(notice) : '');
  const kindLabel = selected?.scope === 'partial' ? translateCopy('openingpresetsworkspace.partialCombination') : translateCopy('openingpresetsworkspace.completeOpening');
  const position = selectedId ? translateCopy('openingpresetsworkspace.position', {
    value1: String(collection.openingPresetOrder.indexOf(selectedId) + 1),
    value2: String(collection.openingPresetOrder.length),
  }) : '';
  const name = selected ? selected.displayName || translateCopy('openingpresetsworkspace.untitledPreset') : '';

  return (
    <TooltipProvider delayDuration={250}>
      <section className="c-ed-section c-opening" data-view={phoneView} aria-labelledby="opening-presets-title">
        <SectionHead
          headingId="opening-presets-title"
          title={translateCopy('openingpresetsworkspace.openingPresets')}
          titleExtras={(
            <HelpHint label={translateCopy('openingpresetsworkspace.openingPresets')}>
              {translateCopy('openingpresetsworkspace.completeOpeningsContainCharacterSettingsAndOpeningContentPartial')}
            </HelpHint>
          )}
          actions={(
            <span className={saveMessage ? 'c-opening-feedback is-error' : 'c-opening-feedback'} role="status" aria-live="polite"
              aria-label={translateCopy('openingpresetsworkspace.openingPresetActions')} title={feedback || undefined}>{feedback}</span>
          )}
        />
        <div className="c-opening__page">
          <div className="c-opening__main">
            <div className="c-opening__layout" data-view={phoneView}>
              <OpeningPresetList presets={collection.openingPresets} order={collection.openingPresetOrder} selectedId={selectedId}
                editable={editable} atLimit={atLimit} onSelect={open} onMove={move} onCreate={add} />
              <div className="c-opening__pane">
                <div className="c-opening__back">
                  <Button type="button" variant="ghost" size="sm" onClick={() => setPhoneView('list')}><ChevronLeft aria-hidden="true" />{translateCopy('openingpresetsworkspace.backToPresets')}</Button>
                  <span>{position}</span>
                </div>
                <article className="c-opening-editor c-panel" aria-label={name || undefined}>
                  {selected && selectedId ? (
                    <>
                      <header className="c-opening-editor__head">
                        <div className="c-opening-editor__text">
                          <div className="c-opening-editor__title">
                            <Tip label={name}><h3 tabIndex={0}>{name}</h3></Tip>
                          </div>
                          <div className="c-opening-editor__meta">
                            <Badge variant="outline">{kindLabel}</Badge>
                            <HelpHint label={kindLabel} size="compact">
                              {selected.scope === 'partial' ? translateCopy('openingpresetsworkspace.partialCombinationHint') : translateCopy('openingpresetsworkspace.completeOpeningHint')}
                            </HelpHint>
                          </div>
                        </div>
                        <div className="c-opening-editor__actions">
                          <Tip label={translateCopy('openingpresetsworkspace.copyPreset')}>
                            <Button type="button" variant="outline" size="icon" disabled={!editable || atLimit} aria-label={translateCopy('openingpresetsworkspace.copyPreset')} onClick={duplicate}><Copy aria-hidden="true" /></Button>
                          </Tip>
                          <Tip label={translateCopy('openingpresetsworkspace.deletePreset')}>
                            <Button ref={deleteButton} type="button" variant="outline" size="icon" className="c-opening-danger" disabled={!editable} aria-label={translateCopy('openingpresetsworkspace.deletePreset')} onClick={() => setDeleteOpen(true)}><Trash2 aria-hidden="true" /></Button>
                          </Tip>
                        </div>
                      </header>
                      <OpeningPresetForm key={selectedId} entryId={selectedId} value={selected} disabled={!editable}
                        focusPointer={selectionId === selectedPresetId ? focusPointer : null}
                        previewMode={previewMode} onPreviewMode={setPreviewMode}
                        entryNames={entryNames} otherCompanions={otherCompanions} onLoadEntries={loadEntryNames}
                        onChange={(content) => controller.update({ ...collection, openingPresets: { ...collection.openingPresets, [selectedId]: content } })} />
                    </>
                  ) : (
                    <div className="c-opening-editor__nothing"><p>{translateCopy('openingpresetsworkspace.noPresets')}</p></div>
                  )}
                </article>
              </div>
            </div>
          </div>
          <aside className="c-opening__aside">
            {selected && selectedId
              ? <OpeningPresetPreview key={`preview-${selectedId}`} entryId={selectedId} value={selected} source={source} previewMode={previewMode} />
              : <OpeningPresetPreviewCard />}
          </aside>
        </div>
        <ConfirmDialog open={deleteOpen} onOpenChange={setDeleteOpen} title={translateCopy('openingpresetsworkspace.deleteThisPreset')} description={translateCopy('openingpresetsworkspace.willBeRemovedFromTheCurrentDraft', { value1: String(selected?.displayName ?? translateCopy('preset.thisPreset')) })} confirmLabel={translateCopy('openingpresetsworkspace.deletePreset')} destructive onConfirm={remove} onCloseAutoFocus={(event) => {
          event.preventDefault();
          deleteButton.current?.focus();
        }} />
      </section>
    </TooltipProvider>
  );
}
