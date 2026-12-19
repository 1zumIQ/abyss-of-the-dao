import { WORKSHOP_ENTRY_ORDER_GROUPS } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopInstallableEntryKind } from '@daoyuan/domain/entry-content/kinds';

import type { PreviewerEntryKind, PreviewerEntrySource } from './behavior';
import { characterPreviewerKind } from './character';
import { regexPreviewerKind } from './regex';
import { scriptPreviewerKind } from './script';
import { worldbookPreviewerKind } from './worldbook';

export type {
  PreviewerBuiltinCapture,
  PreviewerEntrySource,
} from './behavior';
export { sameWorldbookRecord } from './entity';
export { projectControlledFields, type PreviewerContentField } from './fields';
export { ledgerRegexEntry, signedRegexBody, signedRegexEvidenceEntry } from './regex';

// Previewer models installation, so it handles only the kinds the host installs.
type PreviewerEntryKinds = { readonly [Kind in WorkshopInstallableEntryKind]: PreviewerEntryKind<Kind> };

/** Per-kind content normalization, local switch, detail fields and installed recognition. */
const PREVIEWER_ENTRY_KINDS = {
  worldbook: worldbookPreviewerKind,
  character: characterPreviewerKind,
  regex: regexPreviewerKind,
  script: scriptPreviewerKind,
} satisfies PreviewerEntryKinds;

export const packageContentFieldIds = Object.values(PREVIEWER_ENTRY_KINDS)
  .flatMap(kind => kind.fields.map(field => field.fieldId));

export function previewerEntryKind<Kind extends WorkshopInstallableEntryKind>(
  kind: Kind,
): PreviewerEntryKind<Kind> {
  const kinds: PreviewerEntryKinds = PREVIEWER_ENTRY_KINDS;
  return kinds[kind];
}

/** The installed source of one observed source kind: the source of the kind that names its collection. */
export function previewerEntrySource(
  kind: PreviewerEntrySource['kind'],
): PreviewerEntrySource {
  return previewerEntryKind(kind).source;
}

/** Installed-entry sources, one per order group, in recognition order. */
export const PREVIEWER_ENTRY_SOURCES: readonly PreviewerEntrySource[] = Object.freeze(
  WORKSHOP_ENTRY_ORDER_GROUPS.map(previewerEntrySource),
);
