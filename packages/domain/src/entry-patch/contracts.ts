import { parseJsonPointer } from '@daoyuan/schema/json-pointer';
import {
  DAOYUAN_CORE_ID,
  isCardOwner,
  workshopEntryKey as workshopEntryPatchTargetKey,
  WORKSHOP_PACKAGE_ID_PATTERN,
  WORKSHOP_RELEASE_ENTRY_ID_PATTERN,
  builtinEntryIdPattern,
} from '@daoyuan/content/workshop-identity';
import { assertStrictJson } from '@daoyuan/schema/canonical-json';
import { blobIdSchema, packageVersionSchema } from '@daoyuan/domain/mod-content/primitives';
import { wellFormedUnicodeTextSchema } from '@daoyuan/schema/text';
import * as z from 'zod';

/** The fixed root owns the card entries outside its built-in DLCs. */
export { DAOYUAN_CORE_ID };

/**
 * Bounds of one signed patch, whose bytes the entry document limit bounds.
 * `operations` covers an item-by-item edit of every full keyword list beside
 * the other fields; the content limits decide how many items a result keeps.
 * Only `copy` and `move` cost more than their own bytes, because evaluation
 * clones values of the document for them: a few copies of the document into
 * itself double it each time. `copiedBytes` bounds the clones of one patch by
 * the largest entry document.
 */
export const WORKSHOP_ENTRY_PATCH_LIMITS = Object.freeze({
  operations: 4_096,
  copiedBytes: 8 * 1024 * 1024,
  pointerLength: 1_024,
  pointerDepth: 32,
} as const);

export type WorkshopEntryPatchJson = z.JSONType;

/** Member names that reach an object's prototype chain rather than its data. */
const PROTOTYPE_MEMBER_NAMES: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

const pointerSchema = z.string()
  .max(WORKSHOP_ENTRY_PATCH_LIMITS.pointerLength)
  .superRefine((pointer, context) => {
    const tokens = parseJsonPointer(pointer);
    if (tokens === null) {
      context.addIssue({ code: 'custom', message: 'Expected an RFC 6901 JSON Pointer' });
      return;
    }
    if (tokens.length > WORKSHOP_ENTRY_PATCH_LIMITS.pointerDepth) {
      context.addIssue({ code: 'custom', message: 'JSON Pointer is nested too deeply' });
    }
    if (tokens.some((token) => PROTOTYPE_MEMBER_NAMES.has(token))) {
      context.addIssue({ code: 'custom', message: 'JSON Pointer must not name a prototype member' });
    }
  });

function isStrictJson(value: unknown): value is WorkshopEntryPatchJson {
  if (value === undefined) return false;
  try {
    assertStrictJson(value);
    return true;
  } catch {
    // The schema reports the value as not strict JSON.
    return false;
  }
}

const valueSchema = z.custom<WorkshopEntryPatchJson>(
  isStrictJson,
  'Patch value must be strict JSON',
);

/**
 * One RFC 6902 operation. Members are exact: an operation carries the fields
 * of its `op` and nothing else, because the signed patch is evaluated as
 * written.
 */
function patchOperation(value: z.ZodType<WorkshopEntryPatchJson>) {
  return z.discriminatedUnion('op', [
    z.strictObject({ op: z.literal('add'), path: pointerSchema, value }),
    z.strictObject({ op: z.literal('remove'), path: pointerSchema }),
    z.strictObject({ op: z.literal('replace'), path: pointerSchema, value }),
    z.strictObject({ op: z.literal('move'), from: pointerSchema, path: pointerSchema }),
    z.strictObject({ op: z.literal('copy'), from: pointerSchema, path: pointerSchema }),
    z.strictObject({ op: z.literal('test'), path: pointerSchema, value }),
  ]);
}

const workshopEntryPatchOperationSchema = patchOperation(valueSchema);
// Tool descriptors need a JSON Schema for the input side of the strict value check.
export const workshopEntryPatchToolOperationSchema = patchOperation(z.json().pipe(valueSchema));

/** The ordered operations of one `replace` entry, evaluated in document order. */
export const workshopDraftEntryPatchSchema = z.array(workshopEntryPatchOperationSchema)
  .max(WORKSHOP_ENTRY_PATCH_LIMITS.operations);
export const workshopEntryPatchSchema = workshopDraftEntryPatchSchema.min(1);

export type WorkshopEntryPatchOperation = z.infer<typeof workshopEntryPatchOperationSchema>;
export type WorkshopEntryPatch = z.infer<typeof workshopEntryPatchSchema>;

/** The signed diff applies only to the exact UTF-8 body of the author's original. */
export const workshopTextPatchSchema = z.strictObject({
  baseVersion: packageVersionSchema,
  baseHash: blobIdSchema,
  diff: wellFormedUnicodeTextSchema.startsWith('@@ -'),
});
export type WorkshopTextPatch = z.infer<typeof workshopTextPatchSchema>;

/**
 * Every package release a signed text patch names as its authoring version,
 * whether or not the selected original still matches. Built-in history is a card
 * version, never a package release.
 */
export function* workshopTextBaseReleases(
  replacements: Iterable<Readonly<{ target: WorkshopEntryPatchTarget; textPatch?: WorkshopTextPatch | undefined }>>,
) {
  for (const { target, textPatch } of replacements) {
    if (textPatch && !isCardOwner(target.packageId)) yield { packageId: target.packageId, version: textPatch.baseVersion };
  }
}

export type WorkshopEntryEdits<P extends readonly WorkshopEntryPatchOperation[] = readonly WorkshopEntryPatchOperation[]> = Readonly<{
  patch?: P | undefined;
  textPatch?: WorkshopTextPatch | undefined;
}>;

/** Only the authored fields, without an entry's kind, identity or carrier metadata. */
export function workshopEntryEdits<P extends readonly WorkshopEntryPatchOperation[]>({ patch, textPatch }: WorkshopEntryEdits<P>) {
  return {
    ...(patch && { patch }),
    ...(textPatch && { textPatch }),
  };
}

// Only drafts can be unfinished. A text edit alone is already complete.
export function workshopDraftEntryEdits({ patch, textPatch }: WorkshopEntryEdits<WorkshopEntryPatch>): WorkshopEntryEdits<WorkshopEntryPatch> {
  if (!textPatch) return { patch: patch ?? [] };
  return patch?.length ? { patch, textPatch } : { textPatch };
}

/** The exact document signed for a replacement, also used for release comparisons. */
export function workshopReplacementDocument<P extends readonly WorkshopEntryPatchOperation[]>(
  entry: WorkshopEntryEdits<P> & { target: WorkshopEntryPatchTarget },
) {
  return { target: entry.target, ...workshopEntryEdits(entry) };
}

/**
 * A built-in entry ID, `daoyuan.<kind>.<name>`. The exact registered card
 * lists the IDs it has; this grammar only tells a built-in ID from a package
 * entry ID and names its kind.
 */
const BUILTIN_ENTRY_ID_PATTERN = builtinEntryIdPattern('[a-z][a-z0-9]{0,31}');

/** The kind a built-in entry ID names, or null when the text is not one. */
export function workshopBuiltinEntryIdKind(entryId: string): string | null {
  return BUILTIN_ENTRY_ID_PATTERN.exec(entryId)?.[1] ?? null;
}

/**
 * The existing entry a `replace` entry patches, by its stable identity: the
 * owner (core, a built-in DLC or an external package) and the
 * owner's entry ID. A target names an entry the owner adds, never another
 * package's patch; resolution checks that against the exact selected owner.
 */
export const workshopEntryPatchTargetSchema = z.strictObject({
  packageId: z.string().max(255),
  entryId: z.string().max(160),
}).superRefine((target, context) => {
  if (isCardOwner(target.packageId)) {
    if (
      workshopBuiltinEntryIdKind(target.entryId) === null
      || target.entryId.normalize('NFC') !== target.entryId
    ) {
      context.addIssue({
        code: 'custom',
        path: ['entryId'],
        message: 'A card target must name a stable built-in entry ID',
      });
    }
    return;
  }
  if (!WORKSHOP_PACKAGE_ID_PATTERN.test(target.packageId)) {
    context.addIssue({
      code: 'custom',
      path: ['packageId'],
      message: 'A target owner must be daoyuan.core or a package ID',
    });
  }
  if (!WORKSHOP_RELEASE_ENTRY_ID_PATTERN.test(target.entryId)) {
    context.addIssue({
      code: 'custom',
      path: ['entryId'],
      message: 'A package target must name a package entry ID',
    });
  }
});
export type WorkshopEntryPatchTarget = z.infer<typeof workshopEntryPatchTargetSchema>;

export { workshopEntryPatchTargetKey };

/** The declaration a finding or a merged field names: one `replace` entry of one exact release. */
export type WorkshopEntryPatchDeclarationRef = Readonly<{
  packageId: string;
  version: string;
  entryId: string;
}>;

export type ReplacementIdentity<
  Kind extends string = string,
  Declaration extends WorkshopEntryPatchDeclarationRef = WorkshopEntryPatchDeclarationRef,
> = Readonly<{
  target: WorkshopEntryPatchTarget;
  kind: Kind;
  ownerVersion: string;
  /** In the order that fixes append order: load order, then binary entry ID. */
  declarations: readonly Declaration[];
}>;

/** Within a pinned Index the exact owner and ordered signed declarations fix the result. */
export function sameReplacementIdentity(left: ReplacementIdentity, right: ReplacementIdentity): boolean {
  return left === right || (
    left.kind === right.kind
    && left.target.packageId === right.target.packageId
    && left.target.entryId === right.target.entryId
    && left.ownerVersion === right.ownerVersion
    && left.declarations.length === right.declarations.length
    && left.declarations.every(({ packageId, version, entryId }, index) => {
      const other = right.declarations[index]!;
      return packageId === other.packageId && version === other.version && entryId === other.entryId;
    })
  );
}

/** Validated inventories have unique targets. Only the order within a target matters. */
export function findReplacementMismatch(recorded: readonly ReplacementIdentity[], planned: readonly ReplacementIdentity[]) {
  const remaining = new Map(planned.map(item => [workshopEntryPatchTargetKey(item.target), item]));
  for (const record of recorded) {
    const key = workshopEntryPatchTargetKey(record.target);
    const selected = remaining.get(key);
    if (!selected || !sameReplacementIdentity(selected, record)) return record;
    remaining.delete(key);
  }
  return remaining.values().next().value;
}

/** A previously patched target needs restoration only while its physical entry survives. */
export function replacementTargetsToRestore<T extends { target: WorkshopEntryPatchTarget }>(
  source: readonly T[],
  planned: readonly { target: WorkshopEntryPatchTarget }[],
  hasAddition: (target: WorkshopEntryPatchTarget) => boolean,
): T[] {
  if (!source.length) return [];
  const covered = new Set(planned.map(({ target }) => workshopEntryPatchTargetKey(target)));
  return source.filter(({ target }) => !covered.has(workshopEntryPatchTargetKey(target))
    && (isCardOwner(target.packageId) || hasAddition(target)));
}
