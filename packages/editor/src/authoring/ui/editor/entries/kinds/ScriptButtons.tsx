'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '../messages';

import { Button } from '@daoyuan/ui/button';
import { Checkbox } from '@daoyuan/ui/checkbox';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { GripVertical, Plus, Trash2 } from 'lucide-react';

import type { DraftScriptEntryV1 } from '@daoyuan/domain/entry-content/draft-content';
import { WORKSHOP_ENTRY_TEXT_MAX_LENGTH } from '@daoyuan/domain/mod-content';
import { AccessibleSortableItem, AccessibleSortableList, reorderByIdentity } from '@daoyuan/editor/ui/components/sortable-list';

type ScriptButtonsProps = Readonly<{
  content: DraftScriptEntryV1;
  disabled: boolean;
  idPrefix: string;
  onChange: (content: DraftScriptEntryV1) => void;
}>;

export function ScriptButtons({ content, disabled, idPrefix, onChange }: ScriptButtonsProps) {
  const translateCopy = useTranslations(messages);
  const buttons = content.button.buttons;
  const setButtons = (next: typeof buttons) => onChange({ ...content, button: { ...content.button, buttons: next } });
  const ids = buttons.map((_, index) => `${idPrefix}-${index}`);
  const label = (id: string) => translateCopy("scriptfields.buttonName", { value1: String(ids.indexOf(id) + 1) });

  return (
    <div className="c-script-buttons">
      <Field orientation="horizontal">
        <FieldLabel htmlFor={`${idPrefix}-enabled`}>{translateCopy("scriptfields.showButtons")}</FieldLabel>
        <Checkbox
          id={`${idPrefix}-enabled`}
          checked={content.button.enabled}
          disabled={disabled}
          onCheckedChange={(enabled) => onChange({ ...content, button: { ...content.button, enabled: enabled === true } })}
        />
        <Button type="button" size="icon-sm" variant="outline" aria-label={translateCopy("scriptfields.addButton")} title={translateCopy("scriptfields.addButton")} disabled={disabled} onClick={() => setButtons([...buttons, { name: '', visible: true }])}>
          <Plus aria-hidden="true" />
        </Button>
      </Field>
      {buttons.length === 0 ? <p className="c-entries-hint">{translateCopy("scriptfields.noButtons")}</p> : null}
      <AccessibleSortableList contextId={`${idPrefix}-sortable`} getItemLabel={label} items={ids} onReorder={(activeId, overId) => {
        const order = reorderByIdentity(ids, activeId, overId);
        if (order) setButtons(order.map((id) => buttons[ids.indexOf(id)]!));
      }}>
        <ol className="c-script-buttons__list">
          {buttons.map((button, index) => {
            const id = ids[index]!;
            const position = String(index + 1);
            return (
              <AccessibleSortableItem key={id} id={id} className="c-script-buttons__item" disabled={disabled}>
                {({ attributes, listeners, setActivatorNodeRef }) => (
                  <>
                    <Button ref={setActivatorNodeRef} type="button" size="icon-sm" variant="ghost" className="c-script-buttons__drag" aria-label={translateCopy("scriptfields.dragButton", { value1: position })} disabled={disabled} {...attributes} {...listeners}>
                      <GripVertical aria-hidden="true" />
                    </Button>
                    <span className="c-script-buttons__number" aria-hidden="true">{index + 1}</span>
                    <Input id={`${id}-name`} aria-label={translateCopy("scriptfields.buttonName", { value1: position })} value={button.name} maxLength={WORKSHOP_ENTRY_TEXT_MAX_LENGTH} disabled={disabled} onChange={(event) => setButtons(buttons.map((item, itemIndex) => itemIndex === index ? { ...item, name: event.currentTarget.value } : item))} />
                    <span className="c-script-buttons__visible">
                      <Checkbox id={`${id}-visible`} aria-label={translateCopy("scriptfields.buttonVisible", { value1: position })} checked={button.visible} disabled={disabled} onCheckedChange={(visible) => setButtons(buttons.map((item, itemIndex) => itemIndex === index ? { ...item, visible: visible === true } : item))} />
                      <FieldLabel htmlFor={`${id}-visible`}>{translateCopy("scriptfields.visible")}</FieldLabel>
                    </span>
                    <Button type="button" size="icon-sm" variant="ghost" aria-label={translateCopy("scriptfields.removeButton", { value1: position })} disabled={disabled} onClick={() => setButtons(buttons.filter((_, itemIndex) => itemIndex !== index))}><Trash2 aria-hidden="true" /></Button>
                  </>
                )}
              </AccessibleSortableItem>
            );
          })}
        </ol>
      </AccessibleSortableList>
    </div>
  );
}
