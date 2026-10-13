import type { Opening, OpeningPresetContent, ProtagonistFields } from '@daoyuan/catalog/opening/contracts';
import { Badge } from '@daoyuan/ui/badge';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import { Textarea } from '@daoyuan/ui/textarea';
import { useEffect } from 'react';

import { WORKSHOP_IMAGE_NAME_MAX_LENGTH } from '@/modules/content/domain';
import { WorkshopHelpHint } from '@/modules/shell/ui/WorkshopHelpHint';

import { focusEditorElement } from '../navigation';

import {
  OpeningCompanionList,
  OpeningFortuneFields,
  OpeningListPresence,
  OpeningTechniqueFields,
} from './OpeningListFields';
import { OpeningCompanionFields, OpeningProtagonistFields } from './OpeningTextFields';

import { OPENING_MODE_LABELS } from '@/modules/content/domain/opening-preset-fields';

function openingFieldId(entryId: string, pointer: string | null): string | null {
  if (!pointer) return null;
  const path = pointer.split('/').slice(1).map((segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~'));
  const content = path[0] === 'openingPresets' ? path.slice(2) : path;
  const prefix = `opening-${entryId}`;
  if (content[0] === 'displayName') return `${prefix}-title`;
  const fields = content[0] === 'values' ? content.slice(1) : content;
  if (fields[0] === 'mode') return `${prefix}-mode`;
  if (fields[0] === 'opening') return `${prefix}-opening-${fields[1] === 'kind' ? 'kind' : 'text'}`;
  if (fields[0] === 'protagonist' && (fields[1] === 'techniques' || fields[1] === 'fortunes')) {
    return `${prefix}-${fields[1]}-${fields[2]}-${fields[3]}`;
  }
  if (fields[0] === 'companions') return `${prefix}-companions-${fields[1]}-${fields[2]}`;
  if (fields[0] === 'protagonist' || fields[0] === 'companion') return `${prefix}-${fields[0]}-${fields[1]}`;
  return null;
}

export function OpeningPresetForm({ entryId, value, disabled, onChange, focusPointer = null }: Readonly<{
  entryId: string;
  value: OpeningPresetContent;
  disabled: boolean;
  onChange: (value: OpeningPresetContent) => void;
  focusPointer?: string | null;
}>) {
  const partial = value.scope === 'partial';
  const protagonist = value.values.protagonist ?? {};
  const opening = value.values.opening;
  const idPrefix = `opening-${entryId}`;

  useEffect(() => {
    if (!focusPointer) return;
    const frame = window.requestAnimationFrame(() => focusEditorElement(openingFieldId(entryId, focusPointer)));
    return () => window.cancelAnimationFrame(frame);
  }, [entryId, focusPointer]);

  function updateProtagonist(next: ProtagonistFields) {
    if (value.scope === 'complete') {
      onChange({ ...value, values: { ...value.values, protagonist: { ...next, name: next.name ?? '' } } });
    } else {
      const values = { ...value.values };
      if (Object.keys(next).length === 0) delete values.protagonist;
      else values.protagonist = next;
      onChange({ ...value, values });
    }
  }

  function toggleProtagonistList(field: 'fortunes' | 'techniques', included: boolean) {
    const next = { ...protagonist };
    if (included) next[field] = [];
    else delete next[field];
    updateProtagonist(next);
  }

  function updateOpening(next: Opening | undefined) {
    if (value.scope === 'complete') {
      const values = { ...value.values };
      if (next === undefined) delete values.opening;
      else values.opening = next;
      onChange({ ...value, values });
    } else {
      const values = { ...value.values };
      if (next === undefined) delete values.opening;
      else values.opening = next;
      onChange({ ...value, values });
    }
  }

  return (
    <article className="c-opening-form c-panel" aria-label="编辑开局预设">
      <header className="c-opening-form__head">
        <h3>{value.displayName || '未命名预设'}</h3>
        <div className="c-opening-form__kind">
          <Badge variant="outline">{partial ? '局部组合' : '完整开局'}</Badge>
          {partial ? (
            <WorkshopHelpHint label="局部组合" size="compact">
              未勾选的字段保留玩家原值，勾选后留空会清空该字段。
              “当前道侣的局部资料”只修改玩家选中的道侣，未选择时不生效。
            </WorkshopHelpHint>
          ) : null}
        </div>
      </header>
      <Field>
        <FieldLabel htmlFor={`${idPrefix}-title`}>预设名称</FieldLabel>
        <Input id={`${idPrefix}-title`} value={value.displayName} disabled={disabled} maxLength={WORKSHOP_IMAGE_NAME_MAX_LENGTH} onChange={(event) => onChange({ ...value, displayName: event.currentTarget.value })} />
      </Field>
      {value.scope === 'complete' ? (
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-mode`}>开局模式</FieldLabel>
          <NativeSelect id={`${idPrefix}-mode`} disabled={disabled} value={value.values.mode} onChange={(event) => {
            const mode = event.currentTarget.value;
            if (mode === 'simple' || mode === 'normal' || mode === 'hard') onChange({ ...value, values: { ...value.values, mode } });
          }}>
            {Object.entries(OPENING_MODE_LABELS).map(([mode, label]) => <NativeSelectOption value={mode} key={mode}>{label}</NativeSelectOption>)}
          </NativeSelect>
        </Field>
      ) : null}

      <details className="c-opening-group" aria-label="人物资料" open>
        <summary>人物资料</summary>
        <div className="c-opening-group__body">
          <OpeningProtagonistFields value={protagonist} partial={partial} disabled={disabled} idPrefix={`${idPrefix}-protagonist`} onChange={updateProtagonist} />
        </div>
      </details>

      <details className="c-opening-group">
        <summary>功法与气运 <span>{(protagonist.techniques?.length ?? 0) + (protagonist.fortunes?.length ?? 0)} 项</span></summary>
        <div className="c-opening-group__body">
          <section className="c-opening-subgroup" aria-label="功法列表">
            <div className="c-opening-subgroup__head"><h4>功法</h4>{partial ? <OpeningListPresence title="功法" included={protagonist.techniques !== undefined} disabled={disabled} onChange={(included) => toggleProtagonistList('techniques', included)} /> : null}</div>
            <OpeningTechniqueFields value={protagonist.techniques ?? []} disabled={disabled || (partial && protagonist.techniques === undefined)} idPrefix={`${idPrefix}-techniques`} onChange={(techniques) => updateProtagonist({ ...protagonist, techniques })} />
          </section>
          <section className="c-opening-subgroup" aria-label="气运列表">
            <div className="c-opening-subgroup__head"><h4>气运</h4>{partial ? <OpeningListPresence title="气运" included={protagonist.fortunes !== undefined} disabled={disabled} onChange={(included) => toggleProtagonistList('fortunes', included)} /> : null}</div>
            <OpeningFortuneFields value={protagonist.fortunes ?? []} disabled={disabled || (partial && protagonist.fortunes === undefined)} idPrefix={`${idPrefix}-fortunes`} onChange={(fortunes) => updateProtagonist({ ...protagonist, fortunes })} />
          </section>
        </div>
      </details>

      <details className="c-opening-group">
        <summary>同行道侣 <span>{value.values.companions?.length ?? 0} 人</span></summary>
        <div className="c-opening-group__body">
          {partial ? <OpeningListPresence title="道侣列表" included={value.values.companions !== undefined} disabled={disabled} onChange={(included) => {
            const values = { ...value.values };
            if (included) values.companions = [];
            else delete values.companions;
            onChange({ ...value, values });
          }} /> : null}
          <OpeningCompanionList value={value.values.companions ?? []} disabled={disabled || (partial && value.values.companions === undefined)} idPrefix={`${idPrefix}-companions`} onChange={(companions) => onChange(value.scope === 'complete'
            ? { ...value, values: { ...value.values, companions } }
            : { ...value, values: { ...value.values, companions } })} />
        </div>
      </details>

      {value.scope === 'partial' ? (
        <details className="c-opening-group" aria-label="当前道侣的局部资料">
          <summary>当前道侣的局部资料</summary>
          <div className="c-opening-group__body">
            <OpeningCompanionFields value={value.values.companion ?? {}} disabled={disabled} partial idPrefix={`${idPrefix}-companion`} onChange={(companion) => {
              const values = { ...value.values };
              if (Object.keys(companion).length === 0) delete values.companion;
              else values.companion = companion;
              onChange({ ...value, values });
            }} />
          </div>
        </details>
      ) : null}

      <details className="c-opening-group">
        <summary>情景与开场</summary>
        <div className="c-opening-group__body">
          <OpeningListPresence title="开场" included={opening !== undefined} disabled={disabled} onChange={(included) => {
            updateOpening(included ? { kind: 'generated', scene: '' } : undefined);
          }} />
          {opening ? (
            <>
              <Field>
                <FieldLabel htmlFor={`${idPrefix}-opening-kind`}>开场方式</FieldLabel>
                <NativeSelect id={`${idPrefix}-opening-kind`} disabled={disabled} value={opening.kind} onChange={(event) => {
                  const next = event.currentTarget.value === 'fixed'
                    ? { kind: 'fixed' as const, text: opening.kind === 'generated' ? opening.scene : opening.text }
                    : { kind: 'generated' as const, scene: opening.kind === 'fixed' ? opening.text : opening.scene };
                  updateOpening(next);
                }}>
                  <NativeSelectOption value="generated">情景生成</NativeSelectOption>
                  <NativeSelectOption value="fixed">固定开场</NativeSelectOption>
                </NativeSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor={`${idPrefix}-opening-text`}>{opening.kind === 'fixed' ? '开场正文' : '情景描述'}</FieldLabel>
                <Textarea id={`${idPrefix}-opening-text`} disabled={disabled} rows={6} maxLength={16384} value={opening.kind === 'fixed' ? opening.text : opening.scene} onChange={(event) => {
                  const next = opening.kind === 'fixed' ? { ...opening, text: event.currentTarget.value } : { ...opening, scene: event.currentTarget.value };
                  updateOpening(next);
                }} />
              </Field>
            </>
          ) : <p className="c-opening-note">{partial ? '不修改玩家当前的开场。' : '默认根据人物配置生成开场。'}</p>}
        </div>
      </details>
    </article>
  );
}
