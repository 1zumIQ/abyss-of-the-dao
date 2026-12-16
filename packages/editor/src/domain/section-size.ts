import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { OPENING_PRESET_MAX_BYTES } from '@daoyuan/domain/opening/contracts';
import { WORKSHOP_ENTRY_SOURCE_MAX_BYTES } from '@daoyuan/domain/entry-content/resource';

import type {
  AuthoringDraftEntry,
  ReadonlyAuthoringDraftData,
} from '@daoyuan/domain/mod-content/draft';
import type { AuthoringDraftSliceAddressV2 } from '@daoyuan/domain/mod-content/draft-slices';

import { WorkshopAuthoringError } from './contracts';
import type { WorkshopDraftEntry } from '@daoyuan/domain/entry-content';

const utf8Encoder = new TextEncoder();

/**
 * Source representation budgets owned by Workshop Authoring.
 *
 * The entry budget is the writer gate for script capacity (#313): the archive,
 * ReleaseDocument and installation readers already admit more
 * (`WORKSHOP_DYMOD_LIMITS.entryDocumentBytes`), but an entry must also be read
 * back by the editor through one browser JSON response, which is capped at
 * 8 MiB (`MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES`), including the envelope.
 */
export const WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES = WORKSHOP_ENTRY_SOURCE_MAX_BYTES;
export const WORKSHOP_AUTHORING_README_SOURCE_MAX_BYTES = 2 * 1024 * 1024;
export const WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES = 512 * 1024;
export const WORKSHOP_AUTHORING_OPENING_PRESETS_SOURCE_MAX_BYTES = 2 * 1024 * 1024;

/**
 * JSON budget of an ordinary authoring command. A command carrying a section's
 * source adds this to that source budget for its envelope and other fields.
 */
export const WORKSHOP_AUTHORING_COMMAND_MAX_BYTES = 64 * 1024;

export function workshopAuthoringTextByteLength(value: string): number {
  return utf8Encoder.encode(value).byteLength;
}

export function workshopAuthoringCanonicalDocumentByteLength(value: unknown): number {
  return workshopAuthoringTextByteLength(requireCanonicalJson(value));
}

function requireSectionSize(
  section: 'CSS file' | 'entry' | 'README' | 'opening preset' | 'opening presets',
  byteLength: number,
  maxBytes: number,
): number {
  if (byteLength > maxBytes) {
    throw new WorkshopAuthoringError(
      'AUTHORING_SECTION_TOO_LARGE',
      `The Workshop ${section} exceeds its content size limit`,
    );
  }
  return byteLength;
}

export function requireWorkshopAuthoringReadmeSize(readme: string | null): number {
  return requireSectionSize(
    'README',
    readme === null ? 0 : workshopAuthoringTextByteLength(readme),
    WORKSHOP_AUTHORING_README_SOURCE_MAX_BYTES,
  );
}

export function requireWorkshopAuthoringStyleSize(content: string): number {
  return requireSectionSize(
    'CSS file',
    workshopAuthoringTextByteLength(content),
    WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES,
  );
}

/**
 * A reference is small; its resource keeps the matching bound at upload
 * (`WORKSHOP_ENTRY_CONTENT_MAX_BYTES`, this budget plus the resource tag).
 */
/** Any entry an authoring carrier or command of any entry-content version holds. */
export function requireWorkshopAuthoringEntrySize(entry: WorkshopDraftEntry | AuthoringDraftEntry | Readonly<{ type: string }>): number {
  return requireSectionSize(
    'entry',
    workshopAuthoringCanonicalDocumentByteLength(entry),
    WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES,
  );
}

/**
 * Enforces the per-section limits on a complete, already-decoded Draft.
 *
 * Command-specific checks may reject oversized input before taking database locks, but this
 * invariant is the authoritative write guard for server-generated mutations as well.
 */
export function requireWorkshopAuthoringDraftSectionSizes(
  draft: ReadonlyAuthoringDraftData,
): void {
  requireWorkshopAuthoringOpeningPresetsSize({ openingPresets: draft.openingPresets, openingPresetOrder: draft.ordering.openingPresetOrder });
  requireWorkshopAuthoringReadmeSize(draft.readme);
  Object.values(draft.styles).forEach(requireWorkshopAuthoringStyleSize);
  Object.values(draft.entries).forEach(requireWorkshopAuthoringEntrySize);
}

export function requireWorkshopAuthoringChangedSliceSizes(
  draft: ReadonlyAuthoringDraftData,
  changedSlices: readonly AuthoringDraftSliceAddressV2[],
): void {
  for (const address of changedSlices) {
    if (address.kind === 'opening_presets') {
      requireWorkshopAuthoringOpeningPresetsWriteSize({ openingPresets: draft.openingPresets, openingPresetOrder: draft.ordering.openingPresetOrder });
      continue;
    }
    if (address.kind === 'readme') {
      requireWorkshopAuthoringReadmeSize(draft.readme);
      continue;
    }
    if (address.kind === 'style') {
      const content = draft.styles[address.itemKey];
      if (content !== undefined) requireWorkshopAuthoringStyleSize(content);
      continue;
    }
    if (address.kind === 'entry') {
      const entry = draft.entries[address.itemKey];
      if (entry !== undefined) requireWorkshopAuthoringEntrySize(entry);
    }
  }
}

export function requireWorkshopAuthoringOpeningPresetsSize(value: Readonly<{
  openingPresets: ReadonlyAuthoringDraftData['openingPresets'];
  openingPresetOrder: readonly string[];
}>): number {
  return requireSectionSize('opening presets', workshopAuthoringCanonicalDocumentByteLength(value), WORKSHOP_AUTHORING_OPENING_PRESETS_SOURCE_MAX_BYTES);
}

export function requireWorkshopAuthoringOpeningPresetsWriteSize(
  value: Parameters<typeof requireWorkshopAuthoringOpeningPresetsSize>[0],
): number {
  const byteLength = requireWorkshopAuthoringOpeningPresetsSize(value);
  // Admission must fit the existing directory/export reader, including its ID.
  // Keep persisted inline readers unchanged so older drafts remain editable.
  for (const [entryId, preset] of Object.entries(value.openingPresets)) {
    requireSectionSize('opening preset', workshopAuthoringCanonicalDocumentByteLength({ ...preset, entryId }), OPENING_PRESET_MAX_BYTES);
  }
  return byteLength;
}
