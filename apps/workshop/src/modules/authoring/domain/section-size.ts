import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import type { AuthoringDraftDataV1, DraftEntryV1 } from '@/modules/content/domain';

import { WorkshopAuthoringError } from './contracts';

const utf8Encoder = new TextEncoder();

/** Source representation budgets owned by Workshop Authoring. */
export const WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES = 1024 * 1024;
export const WORKSHOP_AUTHORING_README_SOURCE_MAX_BYTES = 2 * 1024 * 1024;
export const WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES = 512 * 1024;

export function workshopAuthoringTextByteLength(value: string): number {
  return utf8Encoder.encode(value).byteLength;
}

export function workshopAuthoringCanonicalDocumentByteLength(value: unknown): number {
  return workshopAuthoringTextByteLength(requireCanonicalJson(value));
}

function requireSectionSize(
  section: 'CSS file' | 'entry' | 'README',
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

export function requireWorkshopAuthoringEntrySize(entry: DraftEntryV1): number {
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
  draft: AuthoringDraftDataV1,
): void {
  requireWorkshopAuthoringReadmeSize(draft.readme);
  Object.values(draft.styles).forEach(requireWorkshopAuthoringStyleSize);
  Object.values(draft.entries).forEach(requireWorkshopAuthoringEntrySize);
}
