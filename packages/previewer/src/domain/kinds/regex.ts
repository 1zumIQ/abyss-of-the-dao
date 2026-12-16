import { tavernCompatibilityRecord } from '@daoyuan/previewer/domain/tavern-local-snapshot';
import {
  regexEntrySchemaV1,
  type RegexEntryV1,
} from '@daoyuan/domain/entry-content/kind-content';
import type { ReleaseDocumentEntry } from '@daoyuan/domain/registry/release-document';
import type { WorkshopTavernSignedRegexEvidenceV1 } from '@daoyuan/rules/tavern-apply';
import { projectWorkshopDymodRegexObservableV2 } from '@daoyuan/rules/tavern-projection';

import { isLocalJsonObject, isRecord } from '@daoyuan/previewer/domain/bounded-json';

import type { PreviewerEntryKind } from './behavior';
import {
  contentFields,
  pickFields,
  projectControlledFields,
} from './fields';

const regexControlledKeys = [
  'runOnEdit',
  'findRegex',
  'trimStrings',
  'replaceString',
  'placement',
  'substituteRegex',
  'minDepth',
  'maxDepth',
  'markdownOnly',
  'promptOnly',
] as const satisfies readonly (keyof RegexEntryV1)[];

const regexFieldLabels = Object.freeze({
  runOnEdit: "Run on edit",
  findRegex: "Match pattern",
  trimStrings: "Trim text",
  replaceString: "Replacement content",
  placement: "Placement",
  substituteRegex: "Substitution mode",
  minDepth: "Minimum depth",
  maxDepth: "Maximum depth",
  markdownOnly: "Markdown only",
  promptOnly: "Prompt only",
} satisfies Readonly<Record<typeof regexControlledKeys[number], string>>);

function controlledRegexContent(entry: RegexEntryV1) {
  return pickFields(entry, regexControlledKeys);
}

/** A Regex is installed as a character Regex labeled by its scriptName. */
export const regexPreviewerKind: PreviewerEntryKind<'regex'> = {
  source: {
    kind: 'regex',
    projections: (snapshot) => snapshot.projection.regexes,
    marker: { records: 'regexes', field: 'scriptName' },
    locate(snapshot, sourceIndex, cardRecords) {
      const tavern = snapshot.format === 'workshop-tavern-snapshot';
      const entries = snapshot.projection.regexes;
      const projection = tavern ? entries[sourceIndex] : entries.find(candidate => candidate.sourceIndex === sourceIndex);
      const raw = tavern
        ? projection && tavernCompatibilityRecord(projection)
        : cardRecords().regexes[sourceIndex];
      if (!isLocalJsonObject(raw)) return null;
      return {
        raw,
        enabled: projection?.enabled ?? null,
        contentIdentity: projection?.contentIdentity ?? null,
      };
    },
    managed(snapshot, sourceIndex) {
      const source = snapshot.tavern?.regexSources[sourceIndex];
      if (source?.managed === undefined || source.managed === null) return null;
      const marker = source.managed;
      return {
        marker,
        placed: marker.kind === 'regex',
        recordedBy: (entry) => entry.kind === 'regex'
          && entry.regexId === marker.regexId
          && entry.regexId === snapshot.projection.regexes[sourceIndex]?.locator?.sourceId,
      };
    },
    locatesLedgerEntry: (snapshot, sourceIndex, entry) => (
      entry.kind === 'regex'
      && snapshot.projection.regexes[sourceIndex]?.locator?.sourceId === entry.regexId
    ),
  },
  body: (entry) => entry.content,
  controlled: controlledRegexContent,
  tavern: {
    observable: projectWorkshopDymodRegexObservableV2,
    parse: (candidate) => regexEntrySchemaV1.parse(candidate),
  },
  normalize(raw, body, original) {
    const projected = projectControlledFields(raw, original);
    if (!isRecord(projected)) return null;
    const parsed = regexEntrySchemaV1.safeParse({ ...body, ...projected });
    return parsed.success ? controlledRegexContent(parsed.data) : null;
  },
  wholeFields: false,
  switchField: { key: 'disabled', inverted: true },
  fields: contentFields('regex', regexControlledKeys, regexFieldLabels),
  signedMarker: (definition) => ({ kind: 'regex', content: definition.content }),
  reusesLedgerMetadata: () => true,
};

/**
 * The Ledger inventory entry when it records a Regex. Regex identity evidence
 * reads the recorded Regex ID; other kinds record none.
 */
export function ledgerRegexEntry<Entry extends Readonly<{ kind: string }>>(
  entry: Entry | undefined,
): Extract<Entry, Readonly<{ kind: 'regex' }>> | undefined {
  return entry?.kind === 'regex' ? entry as Extract<Entry, Readonly<{ kind: 'regex' }>> : undefined;
}

/** The signed Regex body of a release entry, or null when the entry is not a Regex. */
export function signedRegexBody(entry: ReleaseDocumentEntry | undefined): RegexEntryV1 | null {
  return entry?.type === 'regex' ? entry.content : null;
}

/** A signed release entry as the shared unrecorded Ledger Regex rule reads it. */
export function signedRegexEvidenceEntry(
  entry: ReleaseDocumentEntry,
): NonNullable<WorkshopTavernSignedRegexEvidenceV1['entry']> {
  return entry.type === 'regex' ? { kind: 'regex', content: entry.content } : { kind: entry.type };
}
