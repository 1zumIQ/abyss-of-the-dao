import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import type { AuthoringDraftDataV1, DraftEntryV1 } from '@/modules/content/domain';
import {
  DYMOD_MAX_CSS_FILE_BYTES,
  DYMOD_MAX_ENTRY_DOCUMENT_BYTES,
  DYMOD_MAX_README_BYTES,
} from '@/modules/dymod/domain';

import { WorkshopAuthoringError } from './contracts';

const utf8Encoder = new TextEncoder();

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
    DYMOD_MAX_README_BYTES,
  );
}

export function requireWorkshopAuthoringStyleSize(content: string): number {
  return requireSectionSize(
    'CSS file',
    workshopAuthoringTextByteLength(content),
    DYMOD_MAX_CSS_FILE_BYTES,
  );
}

export function requireWorkshopAuthoringEntrySize(entry: DraftEntryV1): number {
  return requireSectionSize(
    'entry',
    workshopAuthoringCanonicalDocumentByteLength(entry),
    DYMOD_MAX_ENTRY_DOCUMENT_BYTES,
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
