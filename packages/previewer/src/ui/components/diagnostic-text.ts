import { messageParts, type MessageParts } from '@daoyuan/i18n/core';

import type { LocalPreviewDiagnosticDetailV1 } from '@daoyuan/previewer/view-model';
import type { LocalPreviewGraphTranslator } from './graph-text';

/** What a check's sentence can mark apart from its words. */
export type LocalPreviewDiagnosticPart =
  /** An item of the configuration by its display name; the page links it when its graph has the node. */
  | Readonly<{ kind: 'item'; nodeId: string; text: string }>
  /** An entry of an item, linked the same way. */
  | Readonly<{ kind: 'entry'; nodeId: string; entryId: string; text: string }>
  /** A version, range, ID or field, exactly as recorded; an ID shortened to its local name keeps the whole one as its title. */
  | Readonly<{ kind: 'code'; text: string; title?: string }>;

/** A check's sentence in the active locale, with its names and values still marked. */
export type LocalPreviewDiagnosticText = MessageParts<LocalPreviewDiagnosticPart>;

/** One line of evidence: what it is about, what is wrong with it, and the recorded facts under their labels. */
export type LocalPreviewDiagnosticEvidence = Readonly<{
  text: LocalPreviewDiagnosticText;
  reason: LocalPreviewDiagnosticText | null;
  facts: readonly Readonly<{ label: string; value: LocalPreviewDiagnosticText }>[];
  repair?: Extract<LocalPreviewDiagnosticDetailV1, { kind: 'static-directory' | 'replacement' }>;
}>;

/** Writes one graph message with marked values. */
export function diagnosticText(
  t: LocalPreviewGraphTranslator,
  key: Parameters<LocalPreviewGraphTranslator>[0],
  parameters: Parameters<typeof messageParts<LocalPreviewDiagnosticPart>>[1] = {},
): LocalPreviewDiagnosticText {
  return messageParts<LocalPreviewDiagnosticPart>(t(key), parameters);
}

export function diagnosticCode(text: string | number): LocalPreviewDiagnosticPart {
  return { kind: 'code', text: String(text) };
}

export function diagnosticVersion(version: string): LocalPreviewDiagnosticPart {
  return diagnosticCode(`v${version}`);
}

export function joinDiagnosticText(
  items: readonly (LocalPreviewDiagnosticPart | LocalPreviewDiagnosticText)[],
  separator: string,
): LocalPreviewDiagnosticText {
  return items.flatMap((item, index) => [...(index === 0 ? [] : [separator]), ...('kind' in item ? [item] : item)]);
}
