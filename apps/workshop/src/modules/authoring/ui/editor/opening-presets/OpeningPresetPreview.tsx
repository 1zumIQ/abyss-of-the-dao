import { openingPresetContentSchema, type Mode, type OpeningPresetContent } from '@daoyuan/catalog/opening/contracts';
import {
  getOpeningAtomicValue,
  getOpeningDirectoryPreset,
  OPENING_DIRECT_FIELDS,
  OPENING_ITEM_FIELDS,
  type AtomicField,
  type DirectorySource,
} from '@daoyuan/catalog/opening/directory';
import { applyOpeningPreset, createOpeningDraft } from '@daoyuan/catalog/opening/rules';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import { useMemo, useState } from 'react';

import { buildOpeningDirectory } from '@/modules/registry/domain/opening-directory-projection';

import { OPENING_MODE_LABELS, OPENING_VALUE_LABELS as VALUE_LABELS } from '@/modules/content/domain/opening-preset-fields';
import { OpeningValuePreview } from '@/modules/registry/ui/OpeningPresetValues';
import { WorkshopHelpHint } from '@/modules/shell/ui/WorkshopHelpHint';

function fieldLabel(field: AtomicField): string {
  if (field === 'protagonist') return '人物资料';
  if (field === 'companion') return '当前道侣资料';
  if (field === 'opening') return '情景与开场';
  if (field === 'companions') return '同行道侣';
  if (field === 'protagonist.fortunes') return '气运';
  if (field === 'protagonist.techniques') return '功法';
  const [target, key = ''] = field.split('.');
  return `${target === 'protagonist' ? '人物' : '道侣'} · ${VALUE_LABELS[key] ?? key}`;
}

export function OpeningPresetPreview({ entryId, value, source }: Readonly<{
  entryId: string;
  value: OpeningPresetContent;
  source: DirectorySource;
}>) {
  const [previewMode, setPreviewMode] = useState<Mode>('simple');
  const preview = useMemo(() => {
    const parsed = openingPresetContentSchema.safeParse(value);
    if (!parsed.success) return { kind: 'invalid' as const, issues: parsed.error.issues };
    try {
      const directory = buildOpeningDirectory([{ ...source, openingPresets: { [entryId]: parsed.data }, openingPresetOrder: [entryId] }]);
      const preset = getOpeningDirectoryPreset(directory, 0);
      const result = applyOpeningPreset(createOpeningDraft(previewMode), preset);
      return { kind: 'ready' as const, directory, result };
    } catch {
      return { kind: 'unavailable' as const };
    }
  }, [entryId, previewMode, source, value]);

  return (
    <aside className="c-opening-preview c-panel" aria-label="开局预设预览">
      <header className="c-opening-preview__head">
        <h3>预览</h3>
        <WorkshopHelpHint label="开局预设预览" size="compact">
          查看载入预设后的效果和各步骤的可选内容。空白内容不会显示为独立选项。
        </WorkshopHelpHint>
      </header>
      {value.scope === 'partial' ? (
        <Field>
          <FieldLabel htmlFor="opening-preview-mode">预览玩家模式</FieldLabel>
          <NativeSelect id="opening-preview-mode" value={previewMode} onChange={(event) => {
            const mode = event.currentTarget.value;
            if (mode === 'simple' || mode === 'normal' || mode === 'hard') setPreviewMode(mode);
          }}>
            {Object.entries(OPENING_MODE_LABELS).map(([mode, label]) => <NativeSelectOption key={mode} value={mode}>{label}</NativeSelectOption>)}
          </NativeSelect>
        </Field>
      ) : <p className="c-opening-note">开局模式：{OPENING_MODE_LABELS[value.values.mode]}</p>}

      {preview.kind === 'invalid' ? (
        <div role="status" className="c-opening-preview__issues">
            <h4>请修正以下内容</h4>
          <ul>{preview.issues.map((issue, index) => {
            const field = issue.path.at(-1);
            const label = typeof field === 'string' ? VALUE_LABELS[field] : undefined;
            const message = issue.code === 'custom' ? issue.message
              : issue.code === 'too_big' ? '内容超过长度或数量上限。'
                : issue.code === 'too_small' ? '请填写非空名称或至少一项内容。'
                  : '请检查内容格式。';
            return <li key={index}>{label ? `${label}：` : ''}{message}</li>;
          })}</ul>
        </div>
      ) : preview.kind === 'unavailable' ? <p role="status">请先完善作品名称和版本，再查看目录预览。</p> : (
        <>
          <section className="c-opening-preview__section" aria-label="载入效果">
            <h4>{value.scope === 'complete' ? '完整载入效果' : '应用到空白草稿'}</h4>
            <OpeningValuePreview value={preview.result.draft.protagonist} />
            <p className="c-opening-note">{preview.result.draft.protagonist.techniques.length} 部功法 · {preview.result.draft.protagonist.fortunes.length} 项气运 · {preview.result.draft.companions.length} 位道侣</p>
            {preview.result.draft.companions.length > 0 ? <OpeningValuePreview value={preview.result.draft.companions.map((companion) => companion.name).join('、')} /> : null}
            <OpeningValuePreview value={preview.result.draft.opening} />
          </section>
          {preview.result.skipped.length > 0 || (value.scope === 'complete' && value.values.mode !== 'simple') ? (
            <section className="c-opening-preview__section" aria-label="模式跳过项">
              <h4>应用提示</h4>
              {preview.result.skipped.length > 0 ? (
                <ul className="c-opening-preview__skipped">{preview.result.skipped.map((issue, index) => <li key={`${issue.field}-${index}`}>{fieldLabel(issue.field as AtomicField)}：{issue.reason}</li>)}</ul>
              ) : null}
              {value.scope === 'complete' && value.values.mode !== 'simple' ? <p className="c-opening-note">玩家仍须完成本次灵根与气运抽取。</p> : null}
            </section>
          ) : null}
          <section className="c-opening-preview__section" aria-label="各步骤可选内容">
            <h4>各步骤可选内容</h4>
            {Object.keys(preview.directory.data.atoms).length === 0 ? <p className="c-opening-note">没有可单独选用的内容。</p> : (
              <div className="c-opening-preview__atoms">
                {OPENING_DIRECT_FIELDS.flatMap((field) => (preview.directory.data.atoms[field] ?? []).map((ref) => (
                  <details key={`${field}-${ref}`} className="c-opening-preview__atom" aria-label={fieldLabel(field)}><summary>{fieldLabel(field)}</summary><OpeningValuePreview value={getOpeningAtomicValue(preview.directory, field, ref)} /></details>
                )))}
                {OPENING_ITEM_FIELDS.flatMap((field) => (preview.directory.data.atoms[field] ?? []).map((ref) => (
                  <details key={`${field}-${ref.presetIndex}-${ref.itemIndex}`} className="c-opening-preview__atom" aria-label={`${fieldLabel(field)} ${ref.itemIndex + 1}`}><summary>{fieldLabel(field)} {ref.itemIndex + 1}</summary><OpeningValuePreview value={getOpeningAtomicValue(preview.directory, field, ref)} /></details>
                )))}
              </div>
            )}
          </section>
        </>
      )}
    </aside>
  );
}
