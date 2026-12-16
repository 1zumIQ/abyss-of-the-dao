import {
  regexEntrySchemaV1,
  type RegexEntryV1,
} from '@daoyuan/domain/entry-content/kind-content';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import type { ReleaseDocumentEntry } from '@daoyuan/domain/registry/release-document';
import { workshopTavernRegexSchemaV2, type WorkshopTavernRegexV2 } from '@daoyuan/domain/tavern';
import type { WorkshopTavernSignedRegexEvidenceV1 } from '@daoyuan/rules/tavern-apply';
import {
  projectTavernOriginalToWorkshopEntryContent,
  projectWorkshopDymodRegexObservableV2,
} from '@daoyuan/rules/tavern-projection';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';

import { isLocalJsonObject, isRecord } from '@daoyuan/previewer/domain/bounded-json';

import type { PreviewerBuiltinCapture, PreviewerBuiltinEntry, PreviewerEntryKind } from './behavior';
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

/**
 * The current Tavern Regex of a built-in entry's captured record, when the
 * binding located it under its registered ID and script name. Its switch is
 * the author default: the live switch is never part of an original.
 */
function capturedTavernRegex(
  entry: PreviewerBuiltinEntry,
  capture: PreviewerBuiltinCapture | null,
): WorkshopTavernRegexV2 | null {
  if (
    capture === null
    || capture.identity.kind !== 'tavern-observable'
    || capture.identity.value.kind !== 'regex'
    || capture.sourceId !== entry.sourceBinding.sourceId
    || capture.sourceName !== entry.sourceBinding.sourceName
  ) {
    return null;
  }
  const parsed = workshopTavernRegexSchemaV2.safeParse({
    ...capture.identity.value.content,
    id: capture.sourceId,
    scriptName: capture.sourceName,
    enabled: entry.defaultEnabled,
  });
  return parsed.success ? parsed.data : null;
}

/**
 * A built-in Regex's published original, read exactly as the Tavern host
 * reads it: the `tavernRegex` its CardManifest states, else the captured
 * Regex while it still hashes to the published behavior, restored by the
 * Rules inverse projection. A value no Entry Content projects to has none.
 */
function builtinRegexOriginal(
  entry: PreviewerBuiltinEntry,
  capture: PreviewerBuiltinCapture | null,
): WorkshopEntryPatchJson | null {
  const tavernRegex = entry.tavernRegex ?? capturedTavernRegex(entry, capture);
  if (tavernRegex === null) return null;
  try {
    return projectTavernOriginalToWorkshopEntryContent({ kind: 'regex', tavernRegex }) as WorkshopEntryPatchJson;
  } catch {
    return null;
  }
}

/** A Regex is installed as a character Regex labeled by its scriptName. */
export const regexPreviewerKind: PreviewerEntryKind<'regex'> = {
  source: {
    kind: 'regex',
    projections: (snapshot) => snapshot.projection.regexes,
    marker: { records: 'regexes', field: 'scriptName' },
    locate(snapshot, sourceIndex, cardRecords) {
      const raw = cardRecords().regexes[sourceIndex];
      if (!isLocalJsonObject(raw)) return null;
      const projection = snapshot.projection.regexes.find(
        (candidate) => candidate.sourceIndex === sourceIndex,
      );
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
  core: {
    original: builtinRegexOriginal,
    matches(capture, expected) {
      if (capture.kind !== 'tavern-observable' || capture.value.kind !== 'regex') return null;
      try {
        const projected = projectWorkshopDymodRegexObservableV2(expected);
        return projected.kind === 'regex' && canonicalJsonEquals(projected.content, capture.value.content);
      } catch {
        return false;
      }
    },
  },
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
  return entry?.type === 'regex' && entry.operation === 'add' ? entry.content : null;
}

/** A signed release entry as the shared unrecorded Ledger Regex rule reads it. */
export function signedRegexEvidenceEntry(
  entry: ReleaseDocumentEntry,
): WorkshopTavernSignedRegexEvidenceV1['entry'] {
  if (entry.operation === 'replace') {
    // A replacement owns no physical entry: the signed release adds none under its ID.
    return undefined;
  }
  return entry.type === 'regex' ? { kind: 'regex', content: entry.content } : { kind: entry.type };
}
