import type { ReviewEntryDiffV1, ReviewJsonValueChangeV1 } from '@daoyuan/domain/content-diff';
import type { Locale } from '@daoyuan/i18n/core';
import { isNamedEntryField } from '@daoyuan/release-presentation/domain/entry-fields';
import { entryKindLabel, type ReleasePreviewKind } from '@daoyuan/release-presentation/domain/entry-kinds';
import { workshopPackageTagLabel } from '@daoyuan/release-presentation/domain/package-tags';
import type { WorkshopPackageTagId } from '@daoyuan/domain/dymod/package-tags';
import type { ReviewSubmissionDiffTransport } from '@daoyuan/review/domain';
import { REVIEW_DIFF_VERSION_POINTER } from '@daoyuan/review/ui/display/diff-counts';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { appendJsonPointer } from '@daoyuan/schema/json-pointer';

type ConversionField = ReviewSubmissionDiffTransport['conversions'][number]['fields'][number];
/** A field that entries converted alike changed to different values. */
export type VaryingField = Extract<ConversionField, { kind: 'varies' }>;

type EntryNaming = Readonly<{ imageLabels: Readonly<Record<string, string>>; locale: Locale }>;

const CONTENT_POINTER = '/content';

/** The engine points into the compared entry; readers know the paths inside its content. */
function contentPointer(pointer: string): string {
  return pointer === CONTENT_POINTER || pointer.startsWith(`${CONTENT_POINTER}/`) ? pointer.slice(CONTENT_POINTER.length) : pointer;
}

function isRecord(value: unknown): value is Record<string, never> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** An object added or removed whole reads as the fields inside it. */
function fieldsOf(change: ReviewJsonValueChangeV1): ReviewJsonValueChangeV1[] {
  if (change.kind === 'changed') return [change];
  const value = change.kind === 'added' ? change.after : change.before;
  if (!isRecord(value) || Object.keys(value).length === 0) return [change];
  return Object.entries(value).flatMap(([key, child]) => {
    const pointer = appendJsonPointer(change.pointer, key);
    return fieldsOf(change.kind === 'added'
      ? { kind: 'added', pointer, after: child }
      : { kind: 'removed', pointer, before: child });
  });
}

function mapSides(
  change: ReviewJsonValueChangeV1,
  map: (value: unknown) => string | string[],
): ReviewJsonValueChangeV1 {
  switch (change.kind) {
    case 'added': return { ...change, after: map(change.after) };
    case 'removed': return { ...change, before: map(change.before) };
    case 'changed': return { ...change, before: map(change.before), after: map(change.after) };
  }
}

/** Whether an image on both sides has another theme, tags or note, which its label does not show. */
function editsImage({ before, after }: Extract<ReviewJsonValueChangeV1, { kind: 'changed' }>): boolean {
  type Image = Readonly<{ assetId: string }>;
  const [were, are] = [before, after].map((images) => (Array.isArray(images) ? images : []) as Image[]);
  return were!.some((image) => are!.some(({ assetId }) => assetId === image.assetId)
    && !are!.some((other) => canonicalJsonEquals(image, other)));
}

/** Kinds and images by their names instead of their identifiers. */
function named(change: ReviewJsonValueChangeV1, { imageLabels, locale }: EntryNaming): ReviewJsonValueChangeV1 {
  if (change.pointer === '/type') return mapSides(change, (kind) => entryKindLabel(kind as ReleasePreviewKind, locale));
  if (change.pointer !== '/images' || (change.kind === 'changed' && editsImage(change))) return change;
  const labels = mapSides(change, (images) => (Array.isArray(images) ? images : []).map(({ assetId }: { assetId: string }) => (
    imageLabels[assetId] ?? assetId
  )));
  // Two images can share a label, and swapping them would read as no change.
  return labels.kind === 'changed' && canonicalJsonEquals(labels.before, labels.after) ? change : labels;
}

/** A new kind explains the other changes, so it leads them. */
function kindFirst<Field extends Readonly<{ pointer: string }>>(fields: readonly Field[]): Field[] {
  return [...fields.filter(({ pointer }) => pointer === '/type'), ...fields.filter(({ pointer }) => pointer !== '/type')];
}

/** The fields a conversion changed in every entry, and the ones that differ between them. */
export function conversionFields(
  fields: readonly ConversionField[],
  naming: EntryNaming,
): (ReviewJsonValueChangeV1 | VaryingField)[] {
  return kindFirst(fields).flatMap((field): (ReviewJsonValueChangeV1 | VaryingField)[] => {
    const pointed = { ...field, pointer: contentPointer(field.pointer) };
    return pointed.kind === 'varies' ? [pointed] : fieldsOf(pointed).map((change) => named(change, naming));
  });
}

function isEmpty(value: unknown): boolean {
  return value === '' || value === null || (typeof value === 'object' && Object.keys(value as object).length === 0);
}

/**
 * What a reader sees of one entry change. An entry added or removed whole
 * lists the fields known by name that hold something; `content` is all of it.
 */
export function entryChangeFields(
  change: ReviewEntryDiffV1,
  naming: EntryNaming,
): Readonly<{ fields: readonly ReviewJsonValueChangeV1[]; content?: unknown }> {
  if (change.kind === 'changed') {
    return {
      fields: kindFirst(change.fields).flatMap((field) => fieldsOf({ ...field, pointer: contentPointer(field.pointer) }))
        .map((field) => named(field, naming)),
    };
  }
  const { content, operation } = change.kind === 'added' ? change.after : change.before;
  const fields = fieldsOf(change.kind === 'added'
    ? { kind: 'added', pointer: '', after: content }
    : { kind: 'removed', pointer: '', before: content });
  return {
    fields: fields
      // A replacement's document is its target and edits, which have no field names.
      .filter((field) => operation === 'replace' || (
        isNamedEntryField(field.pointer) && !isEmpty('after' in field ? field.after : field.before)
      ))
      .map((field) => named(field, naming)),
    content,
  };
}

/** The package's changed fields but its version, with tags by their names. */
export function packageChangeFields(changes: readonly ReviewJsonValueChangeV1[], locale: Locale): ReviewJsonValueChangeV1[] {
  return changes.filter(({ pointer }) => pointer !== REVIEW_DIFF_VERSION_POINTER).map((change) => (
    change.pointer === '/tags'
      ? mapSides(change, (tags) => (tags as WorkshopPackageTagId[]).map((tag) => workshopPackageTagLabel(tag, locale)))
      : change
  ));
}
