'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { codePointLength } from '@daoyuan/schema/text';
import { Button } from '@daoyuan/ui/button';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { Popover, PopoverContent, PopoverTrigger } from '@daoyuan/ui/popover';
import { Textarea } from '@daoyuan/ui/textarea';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntryKindsAt,
} from '@daoyuan/domain/entry-content';
import { isWorkshopEntityEntryKind, type WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/facts';
import { editorEntryKind } from '@daoyuan/editor/domain/kinds';
import { ChevronRight, FileText, Import, PenSquare, Plus, X } from 'lucide-react';
import { useRememberedState } from '@daoyuan/workshop-client/shell/use-remembered-state';
import { useState, type ReactNode } from 'react';

import { EntryTypeIcon } from './EntryOrderGroup';
import { editorEntryForm } from './kinds';
import { entryTypeLabel } from './kinds/presentation';
import { messages } from './messages';

/** New entries by name: the field-edited kinds. Regex and script entries come from a file. */
const NAMED_ENTRY_TYPES = workshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION)
  .filter(isWorkshopEntityEntryKind);

/**
 * The New entry popover. It owns the name being typed, so a keystroke renders
 * the popover alone and not the entry list and form behind it. The name and type
 * are remembered per draft: bulk selection takes the popover's toolbar away.
 */
export function EntryComposer({ draftId, creating, disabled, onCreate, onImport, onReplaceExisting }: Readonly<{
  draftId: string;
  creating: boolean;
  disabled: boolean;
  /** Calls `onCreated` once the entry is stored; a failed creation keeps the popover and its name. */
  onCreate: (type: WorkshopEntityEntryKind, label: string, onCreated: () => void) => void;
  onImport: () => void;
  onReplaceExisting: () => void;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const [open, setOpen] = useState(false);
  const [type, setType] = useRememberedState<WorkshopEntityEntryKind>(`entry-composer-type:${draftId}`, 'worldbook');
  const [label, setLabel] = useRememberedState(`entry-composer-name:${draftId}`, '');
  const labelMax = editorEntryKind(type).labelMaxLength;

  function create() {
    onCreate(type, label, () => {
      setLabel('');
      setOpen(false);
    });
  }

  function startFrom(start: () => void) {
    setOpen(false);
    start();
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" className="c-new" disabled={disabled}>
          <Plus aria-hidden="true" data-icon="inline-start" />
          {translateCopy('browser.new')}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" side="bottom" className="c-composer" aria-label={translateCopy('browser.newEntry')}>
        <div className="c-composer__head">
          <h3>{translateCopy('browser.newEntry')}</h3>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={translateCopy('browser.close')} onClick={() => setOpen(false)}>
            <X aria-hidden="true" />
          </Button>
        </div>
        <div className="c-field">
          <span className="c-label">{translateCopy('entryworkspace.newEntryType')}</span>
          <div className="c-segmented c-segmented--fill" role="group" aria-label={translateCopy('entryworkspace.newEntryType')}>
            {NAMED_ENTRY_TYPES.map((kind) => (
              <button
                key={kind}
                type="button"
                className="c-segmented__item"
                aria-pressed={type === kind}
                onClick={() => setType(kind)}
              >
                <EntryTypeIcon type={kind} />
                {entryTypeLabel(kind, locale)}
              </button>
            ))}
          </div>
        </div>
        <div className="c-field">
          <label className="c-label" htmlFor="entry-new-name">
            {translateCopy('browser.name')}
            <span className="c-label__aside">{`${codePointLength(label)} / ${labelMax}`}</span>
          </label>
          <Textarea
            id="entry-new-name"
            rows={2}
            className="c-composer__name"
            value={label}
            {...codePointLimit(labelMax)}
            placeholder={translateCopy(editorEntryForm(type).namePlaceholder)}
            onChange={(event) => setLabel(event.currentTarget.value.replace(/\n/gu, ''))}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              if (label.trim()) create();
            }}
          />
          <p className="c-hint">{translateCopy('browser.nameHint')}</p>
        </div>
        <div className="c-composer__foot">
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>{translateCopy('browser.cancel')}</Button>
          <Button type="button" disabled={!label.trim() || disabled} onClick={create}>
            {creating ? translateCopy("entryworkspace.creating") : translateCopy('browser.createType', { value1: entryTypeLabel(type, locale).toLocaleLowerCase(locale) })}
          </Button>
        </div>
        <div className="c-composer__or">
          <p>{translateCopy('browser.orStartFrom')}</p>
          <ComposerOption icon={<PenSquare aria-hidden="true" />} title={translateCopy('entryworkspace.replaceExisting')} detail={translateCopy('browser.replaceExistingDetail')} onSelect={() => startFrom(onReplaceExisting)} />
          <ComposerOption icon={<Import aria-hidden="true" />} title={translateCopy('entryworkspace.importTavernJson')} detail={translateCopy('browser.importTavernDetail')} onSelect={() => startFrom(onImport)} />
          <ComposerOption icon={<FileText aria-hidden="true" />} title={translateCopy('browser.importResource')} detail={translateCopy('browser.importResourceDetail')} onSelect={() => startFrom(onImport)} />
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** One way to start an entry other than by name. */
function ComposerOption({ icon, title, detail, onSelect }: Readonly<{ icon: ReactNode; title: string; detail: string; onSelect: () => void }>) {
  return (
    <button type="button" className="c-option" onClick={onSelect}>
      <span className="c-option__icon">{icon}</span>
      <span><b>{title}</b><small>{detail}</small></span>
      <ChevronRight aria-hidden="true" />
    </button>
  );
}
