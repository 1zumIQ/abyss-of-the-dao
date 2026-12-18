'use client';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { GitCompare, Undo2 } from 'lucide-react';
import { useState } from 'react';

import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content';
import { isWorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';

import { Segmented, Tip } from './kinds/field-ui';
import { messages } from './messages';

type Json = WorkshopEntryPatchJson;
type MessageKey = keyof typeof messages.en;
type FieldKind = 'list' | 'bool' | 'text' | 'value' | 'position' | 'images' | 'json';

/** A row of the comparison: where its value is, and every path a revert puts back. */
type DiffField = Readonly<{
  id: string;
  label: string;
  path: readonly string[];
  revertPaths: readonly (readonly string[])[];
  kind: FieldKind;
}>;

type Token = Readonly<{ text: string; full: string; cut: boolean; className: string }>;

const POSITION_KEYS = [
  'worldbookfields.beforeCharacterDefinition',
  'worldbookfields.afterCharacterDefinition',
  'worldbookfields.beforeAuthorSNote',
  'worldbookfields.afterAuthorSNote',
  'worldbookfields.atSpecifiedDepth',
  'worldbookfields.beforeExampleMessages',
  'worldbookfields.afterExampleMessages',
  'worldbookfields.atSpecifiedOutlet',
] as const satisfies readonly MessageKey[];

/** The worldbook fields an author changes most, always listed in this order. */
const ENTITY_FIELDS: readonly Readonly<{ id: string; label: MessageKey; path: readonly string[]; kind: FieldKind; also?: readonly string[] }>[] = [
  { id: 'keys', label: 'fields.primaryKeywords', path: ['worldbook', 'keys'], kind: 'list' },
  { id: 'secondary-keys', label: 'fields.secondaryKeywords', path: ['worldbook', 'secondary_keys'], kind: 'list' },
  { id: 'comment', label: 'fields.nameNote', path: ['worldbook', 'comment'], kind: 'value' },
  { id: 'content', label: 'fields.content', path: ['worldbook', 'content'], kind: 'text' },
  { id: 'enabled', label: 'fields.enabled', path: ['worldbook', 'enabled'], kind: 'bool' },
  // The top-level position is derived from the extension's; a revert puts back both.
  { id: 'position', label: 'fields.position', path: ['worldbook', 'extensions', 'position'], kind: 'position', also: ['worldbook', 'position'] },
  { id: 'order', label: 'fields.order', path: ['worldbook', 'insertion_order'], kind: 'value' },
  { id: 'display-order', label: 'fields.displayOrder', path: ['worldbook', 'extensions', 'display_index'], kind: 'value' },
];

function isObject(value: Json | undefined): value is Readonly<Record<string, Json>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function valueAt(content: Json, path: readonly string[]): Json | undefined {
  let current: Json | undefined = content;
  for (const key of path) {
    if (!isObject(current)) return undefined;
    current = current[key];
  }
  return current;
}

function withValueAt(content: Json, path: readonly string[], value: Json | undefined): Json {
  const [key, ...rest] = path;
  if (key === undefined) return value ?? null;
  const object: Record<string, Json> = isObject(content) ? { ...content } : {};
  const next = rest.length === 0 ? value : withValueAt(object[key] ?? {}, rest, value);
  if (next === undefined) delete object[key];
  else object[key] = next;
  return object;
}

/** Changed members of the objects at `prefix` that no listed field covers, as rows of their own. */
function otherChangedFields(
  original: Json,
  edited: Json,
  prefix: readonly string[],
  covered: ReadonlySet<string>,
  nested: readonly string[],
): DiffField[] {
  const before = valueAt(original, prefix);
  const after = valueAt(edited, prefix);
  const keys = new Set([...Object.keys(isObject(before) ? before : {}), ...Object.keys(isObject(after) ? after : {})]);
  const fields: DiffField[] = [];
  for (const key of [...keys].sort()) {
    const path = [...prefix, key];
    const id = path.join('.');
    if (covered.has(id) || nested.includes(id)) continue;
    if (canonicalJsonEquals(valueAt(original, path) ?? null, valueAt(edited, path) ?? null)) continue;
    fields.push({ id, label: key, path, revertPaths: [path], kind: id === 'images' ? 'images' : 'json' });
  }
  return fields;
}

function diffFields(kind: WorkshopEntryKind, original: Json, edited: Json, t: (key: MessageKey) => string): DiffField[] {
  if (!isWorkshopEntityEntryKind(kind)) return otherChangedFields(original, edited, [], new Set(), []);
  const listed: DiffField[] = ENTITY_FIELDS.map((field) => ({
    id: field.id,
    label: t(field.label),
    path: field.path,
    revertPaths: field.also ? [field.path, field.also] : [field.path],
    kind: field.kind,
  }));
  const covered = new Set(ENTITY_FIELDS.flatMap((field) => [field.path.join('.'), ...(field.also ? [field.also.join('.')] : [])]));
  const images = otherChangedFields(original, edited, [], covered, ['worldbook'])
    .map((field) => (field.id === 'images' ? { ...field, label: t('diff.images') } : field));
  return [
    ...listed,
    ...images,
    ...otherChangedFields(original, edited, ['worldbook'], covered, ['worldbook.extensions']),
    ...otherChangedFields(original, edited, ['worldbook', 'extensions'], covered, []),
  ];
}

/** A JSON value as text: strings as they are, everything else as JSON. */
function asText(value: Json | undefined): string {
  if (value === undefined) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function shorten(text: string, length: number): Readonly<{ text: string; cut: boolean }> {
  return text.length > length ? { text: `${text.slice(0, length)}…`, cut: true } : { text, cut: false };
}

/** The tokens of one side of a row, marked against the other side. */
function tokensFor(
  field: DiffField,
  value: Json | undefined,
  other: Json | undefined,
  side: 'original' | 'draft',
  t: (key: MessageKey, parameters?: Readonly<Record<string, string>>) => string,
): Token[] {
  const changedClass = side === 'draft' ? 'v2-ins' : 'v2-del';
  const same = canonicalJsonEquals(value ?? null, other ?? null);
  const plain = (text: string, className = ''): Token => ({ text, full: text, cut: false, className });
  if (value === undefined) return [plain(t('diff.unset'), 'v2-diff__none')];
  if (field.kind === 'list' && Array.isArray(value)) {
    const others = Array.isArray(other) ? other.map(asText) : [];
    const items = value.map((item) => {
      const text = asText(item);
      const added = !others.includes(text);
      return { text, full: text, cut: true, className: `v2-tag${added ? (side === 'draft' ? ' v2-tag--added' : ' v2-tag--removed') : ''}` };
    });
    return items.length > 0 ? items : [plain(t('diff.none'), 'v2-diff__none')];
  }
  if (field.kind === 'bool') return [plain(value ? t('diff.on') : t('diff.off'), same ? '' : changedClass)];
  if (field.kind === 'images' && Array.isArray(value)) {
    return [plain(t('diff.imagesCount', { value1: String(value.length) }), same ? '' : changedClass)];
  }
  if (field.kind === 'position') {
    const key = POSITION_KEYS[Number(value)];
    return [plain(key ? t(key) : asText(value), same ? '' : changedClass)];
  }
  if (field.kind === 'text') {
    const text = asText(value);
    if (same) {
      const short = shorten(text, 60);
      return [{ ...short, full: text, className: 'v2-diff__text' }];
    }
    // The first changed line only, after its line number.
    const lines = text.split('\n');
    const otherLines = asText(other).split('\n');
    const index = Math.max(0, lines.findIndex((line, lineIndex) => line !== otherLines[lineIndex]));
    const line = lines[index] ?? '';
    const shown = line || t('diff.removed');
    const short = shorten(shown, 48);
    return [
      plain(t('diff.line', { value1: String(index + 1) }), 'v2-diff__none'),
      { ...short, full: t('diff.lineFull', { value1: String(index + 1), value2: shown }), className: changedClass },
    ];
  }
  const text = asText(value);
  const short = shorten(text, 24);
  return [{ ...short, full: text, className: same ? '' : changedClass }];
}

function Tokens({ tokens }: Readonly<{ tokens: readonly Token[] }>) {
  return (
    <div className="v2-diff__value">
      {tokens.map((token, index) => (token.cut ? (
        <Tip key={index} content={<span className="v2-tip-text">{token.full}</span>}>
          <span className={token.className || undefined} tabIndex={0}>{token.text}</span>
        </Tip>
      ) : (
        <span key={index} className={token.className || undefined}>{token.text}</span>
      )))}
    </div>
  );
}

/**
 * Changes to the original: each field of the original next to this Draft's
 * value, with a revert per changed field and for all of them.
 */
export function ReplacementDiff({
  editable,
  edited,
  kind,
  onChange,
  onRevertAll,
  original,
  ownerVersion,
  patchSize,
}: Readonly<{
  editable: boolean;
  edited: Json;
  kind: WorkshopEntryKind;
  onChange: (content: Json) => void;
  onRevertAll: () => void;
  original: Json;
  ownerVersion: string;
  /** Number of patch operations; a patch can be non-empty while no listed value differs. */
  patchSize: number;
}>) {
  const t = useTranslations(messages);
  const { locale } = useLocale();
  const [view, setView] = useState<'changed' | 'all'>('changed');
  const rows = diffFields(kind, original, edited, t).map((field) => {
    const before = valueAt(original, field.path);
    const after = valueAt(edited, field.path);
    return { field, before, after, changed: !canonicalJsonEquals(before ?? null, after ?? null) };
  });
  const changedCount = rows.filter((row) => row.changed).length;
  const shown = rows.filter((row) => view === 'all' || row.changed);
  const titleId = 'entry-replacement-diff-title';

  const revert = (field: DiffField) => {
    let next = edited;
    for (const path of field.revertPaths) next = withValueAt(next, path, valueAt(original, path));
    onChange(next);
  };

  return (
    <section className="v2-diff" aria-labelledby={titleId}>
      <div className="v2-diff__head">
        <GitCompare aria-hidden="true" />
        <span className="v2-diff__title" id={titleId}>{t('diff.title')}</span>
        <HelpHint label={t('diff.title')} size="compact">{t('diff.help')}</HelpHint>
        <Badge variant="outline">
          {changedCount === 0
            ? t('diff.noChanges')
            : changedCount === 1 ? t('diff.fieldsOne') : t('diff.fieldsMany', { value1: String(changedCount) })}
        </Badge>
        <span className="v2-diff__tools">
          <Segmented
            label={t('diff.shown')}
            value={view}
            options={[['changed', t('diff.changedOnly')], ['all', t('diff.allFields')]]}
            onChange={setView}
          />
          <Button type="button" variant="ghost" size="sm" disabled={!editable || patchSize === 0} onClick={onRevertAll}>
            <Undo2 aria-hidden="true" />
            {t('diff.revertAll')}
          </Button>
        </span>
      </div>
      {shown.length === 0 ? <p className="v2-diff__empty">{t('diff.empty')}</p> : null}
      <table className="v2-diff__table">
        <colgroup>
          <col style={{ width: '11rem' }} />
          <col />
          <col />
          <col style={{ width: '6.5rem' }} />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">{t('diff.field')}</th>
            <th scope="col">{t('diff.original', { value1: ownerVersion })}</th>
            <th scope="col">{t('diff.thisDraft')}</th>
            <th scope="col"><span className="sr-only">{t('diff.revert')}</span></th>
          </tr>
        </thead>
        <tbody>
          {shown.map(({ field, before, after, changed }) => {
            const label = locale === 'en' ? field.label.toLowerCase() : field.label;
            return (
              <tr key={field.id} className={changed ? undefined : 'is-same'}>
                <td className="v2-diff__field">{field.label}<small>{field.path.join('.')}</small></td>
                <td data-label={t('diff.original', { value1: ownerVersion })}>
                  <Tokens tokens={tokensFor(field, before, after, 'original', t)} />
                </td>
                <td data-label={t('diff.thisDraft')}><Tokens tokens={tokensFor(field, after, before, 'draft', t)} /></td>
                <td>
                  {changed ? (
                    <Tip content={t('diff.revertTip', { value1: label })}>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={!editable}
                        onClick={() => revert(field)}
                      >
                        <Undo2 aria-hidden="true" />
                        {t('diff.revert')}
                      </Button>
                    </Tip>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
