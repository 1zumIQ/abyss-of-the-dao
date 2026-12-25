'use client';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { LineDiff } from '@daoyuan/ui/line-diff';
import { diffTextLines, lineDiffRows, revertLineBlock, type LineDiffBlock } from '@daoyuan/ui/line-diff/model';
import { GitCompare, Undo2 } from 'lucide-react';
import { useMemo, useState, type ComponentProps } from 'react';

import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content';
import { isWorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import { JSON_MISSING, readJsonPath, type JsonSlot } from '@daoyuan/schema/json-pointer';
import { worldbookPositionLabels } from '@daoyuan/release-presentation/domain/worldbook-positions';
import { withOriginalSlots, withSlot } from '@daoyuan/editor/domain/entry-replacements';

import { LineBlockRevert, Segmented, Tip } from './kinds/field-ui';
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

/** A row with both sides' values; a member either side lacks is JSON_MISSING. */
type DiffRow = Readonly<{ field: DiffField; before: JsonSlot; after: JsonSlot; changed: boolean }>;

type Token = Readonly<{ text: string; full: string; cut: boolean; className: string }>;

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

function isObject(value: JsonSlot): value is Readonly<Record<string, Json>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Whether two members hold the same JSON; a missing member counts as null. */
function sameSlot(left: JsonSlot, right: JsonSlot): boolean {
  return canonicalJsonEquals(left === JSON_MISSING ? null : left, right === JSON_MISSING ? null : right);
}

/** Changed members of the objects at `prefix` that no listed field covers, as rows of their own. */
function otherChangedFields(
  original: Json,
  edited: Json,
  prefix: readonly string[],
  covered: ReadonlySet<string>,
  nested: readonly string[],
): DiffField[] {
  const before = readJsonPath(original, prefix);
  const after = readJsonPath(edited, prefix);
  const keys = new Set([...Object.keys(isObject(before) ? before : {}), ...Object.keys(isObject(after) ? after : {})]);
  const fields: DiffField[] = [];
  for (const key of [...keys].sort()) {
    const path = [...prefix, key];
    const id = path.join('.');
    if (covered.has(id) || nested.includes(id)) continue;
    if (sameSlot(readJsonPath(original, path), readJsonPath(edited, path))) continue;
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
function asText(value: JsonSlot): string {
  if (value === JSON_MISSING) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function shorten(text: string, length: number): Readonly<{ text: string; cut: boolean }> {
  return text.length > length ? { text: `${text.slice(0, length)}…`, cut: true } : { text, cut: false };
}

/** The tokens of one side of a row, marked against the other side. */
function tokensFor(
  field: DiffField,
  value: JsonSlot,
  other: JsonSlot,
  changed: boolean,
  side: 'original' | 'draft',
  t: (key: MessageKey, parameters?: Readonly<Record<string, string>>) => string,
  positionLabels: readonly string[],
): Token[] {
  const changedClass = side === 'draft' ? 'c-ins' : 'c-del';
  const same = !changed;
  const plain = (text: string, className = ''): Token => ({ text, full: text, cut: false, className });
  if (value === JSON_MISSING) return [plain(t('diff.unset'), 'c-diff__none')];
  if (field.kind === 'list' && Array.isArray(value)) {
    const others = Array.isArray(other) ? other.map(asText) : [];
    const items = value.map((item) => {
      const text = asText(item);
      const added = !others.includes(text);
      return { text, full: text, cut: true, className: `c-tag${added ? (side === 'draft' ? ' c-tag--added' : ' c-tag--removed') : ''}` };
    });
    return items.length > 0 ? items : [plain(t('diff.none'), 'c-diff__none')];
  }
  if (field.kind === 'bool') return [plain(value ? t('diff.on') : t('diff.off'), same ? '' : changedClass)];
  if (field.kind === 'images' && Array.isArray(value)) {
    return [plain(value.length === 1 ? t('diff.imagesCountOne') : t('diff.imagesCount', { value1: String(value.length) }), same ? '' : changedClass)];
  }
  if (field.kind === 'position') {
    return [plain(positionLabels[Number(value)] ?? asText(value), same ? '' : changedClass)];
  }
  if (field.kind === 'text') {
    // A changed text reads as its line diff instead.
    const text = asText(value);
    const short = shorten(text, 60);
    return [{ ...short, full: text, className: 'c-diff__text' }];
  }
  const text = asText(value);
  const short = shorten(text, 24);
  return [{ ...short, full: text, className: same ? '' : changedClass }];
}

function Tokens({ tokens }: Readonly<{ tokens: readonly Token[] }>) {
  return (
    <div className="c-diff__value">
      {tokens.map((token, index) => (token.cut ? (
        <Tip key={index} content={<span className="c-tip-text">{token.full}</span>}>
          <span className={token.className || undefined} tabIndex={0}>{token.text}</span>
        </Tip>
      ) : (
        <span key={index} className={token.className || undefined}>{token.text}</span>
      )))}
    </div>
  );
}

/** A changed text field's line diff, computed again only when one of its texts changes. */
function TextFieldDiff({ before, after, revert }: Readonly<{ before: string; after: string }> & Pick<ComponentProps<typeof LineDiff>, 'revert'>) {
  const { lines, blocks } = useMemo(() => diffTextLines(before, after), [before, after]);
  return <LineDiff rows={lineDiffRows(lines)} blocks={blocks} revert={revert} />;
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
  hasEdits,
}: Readonly<{
  editable: boolean;
  edited: Json;
  kind: WorkshopEntryKind;
  onChange: (content: Json) => void;
  onRevertAll: () => void;
  original: Json;
  ownerVersion: string;
  /** A patch can be non-empty even when no listed value differs. */
  hasEdits: boolean;
}>) {
  const t = useTranslations(messages);
  const { locale } = useLocale();
  const positionLabels = worldbookPositionLabels(locale);
  const [view, setView] = useState<'changed' | 'all'>('changed');
  const rows = diffFields(kind, original, edited, t).map((field): DiffRow => {
    const before = readJsonPath(original, field.path);
    const after = readJsonPath(edited, field.path);
    return { field, before, after, changed: !sameSlot(before, after) };
  });
  const changedCount = rows.filter((row) => row.changed).length;
  const shown = rows.filter((row) => view === 'all' || row.changed);
  const titleId = 'entry-replacement-diff-title';

  const revert = (field: DiffField) => onChange(withOriginalSlots(original, edited, field.revertPaths));
  const revertBlock = (field: DiffField, text: string, block: LineDiffBlock) => onChange(withSlot(edited, field.path, revertLineBlock(text, block)));

  return (
    <section className="c-diff" aria-labelledby={titleId}>
      <div className="c-diff__head">
        <GitCompare aria-hidden="true" />
        <span className="c-diff__title" id={titleId}>{t('diff.title')}</span>
        <HelpHint label={t('diff.title')} size="compact">{t('diff.help')}</HelpHint>
        <Badge variant="outline">
          {changedCount === 0
            ? t('diff.noChanges')
            : changedCount === 1 ? t('diff.fieldsOne') : t('diff.fieldsMany', { value1: String(changedCount) })}
        </Badge>
        <span className="c-diff__tools">
          <Segmented
            label={t('diff.shown')}
            value={view}
            options={[['changed', t('diff.changedOnly')], ['all', t('diff.allFields')]]}
            onChange={setView}
          />
          <Button type="button" variant="ghost" size="sm" disabled={!editable || !hasEdits} onClick={onRevertAll}>
            <Undo2 aria-hidden="true" />
            {t('diff.revertAll')}
          </Button>
        </span>
      </div>
      {shown.length === 0 ? <p className="c-diff__empty">{t('diff.empty')}</p> : null}
      <table className="c-diff__table">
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
            // A changed text field reads as its line diff across both value columns.
            const afterText = asText(after);
            return (
              <tr key={field.id} className={changed ? undefined : 'is-same'}>
                <td className="c-diff__field">{field.label}<small>{field.path.join('.')}</small></td>
                {field.kind === 'text' && changed ? (
                  <td data-label={t('diff.original', { value1: ownerVersion })} colSpan={2} className="c-diff__lines">
                    <TextFieldDiff
                      before={asText(before)}
                      after={afterText}
                      revert={(block) => (
                        <LineBlockRevert
                          disabled={!editable}
                          label={t('diff.revert')}
                          tip={t('diff.revertBlockTip')}
                          onRevert={() => revertBlock(field, afterText, block)}
                        />
                      )}
                    />
                  </td>
                ) : (
                  <>
                    <td data-label={t('diff.original', { value1: ownerVersion })}>
                      <Tokens tokens={tokensFor(field, before, after, changed, 'original', t, positionLabels)} />
                    </td>
                    <td data-label={t('diff.thisDraft')}><Tokens tokens={tokensFor(field, after, before, changed, 'draft', t, positionLabels)} /></td>
                  </>
                )}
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
