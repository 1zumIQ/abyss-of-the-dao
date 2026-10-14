import type { LocalPreviewDiagnosticSubjectV1 } from '@/modules/local-preview/domain/actual-state';
import { matchesCardEntrySourceName } from '@/modules/local-preview/domain/card-entry-name';

import {
  localPreviewDiagnosticDetailMaxLengthV1,
  localPreviewViewModelProfileV1,
} from './profile';

function label(value: string | number | null): string {
  if (value === null) return "Unreadable";
  const text = String(value);
  return text.length > 160 ? `${text.slice(0, 160)}… (truncated)` : text || "Unnamed";
}

const ownershipReasonLabels = {
  unbound: "Not bound to the current character",
  'binding-count': "Incorrect character binding record count",
  'ledger-count': "Incorrect installation record count",
  'invalid-binding': "Character binding record corrupt or unsupported",
  'invalid-ledger': "Installation record corrupt or unsupported",
  'character-mismatch': "Character mismatch",
  'installation-mismatch': "Installation ID mismatch",
  'name-mismatch': "Unbound worldbook name differs from the installation record",
  'multiple-candidates': "Multiple worldbooks match the installation record; no unique match",
} as const;

/** Only locator and environment facts enter this bounded, local UI summary. */
export function presentLocalPreviewDiagnosticSubjects(
  subjects: readonly LocalPreviewDiagnosticSubjectV1[],
): Readonly<{ details: readonly string[]; omittedDetailCount: number }> {
  const details: string[] = [];
  let omittedDetailCount = 0;
  const add = (text: string) => {
    if (details.length === localPreviewViewModelProfileV1.diagnosticDetails) {
      omittedDetailCount += 1;
      return;
    }
    details.push(text.length > localPreviewDiagnosticDetailMaxLengthV1
      ? `${text.slice(0, localPreviewDiagnosticDetailMaxLengthV1 - 8)}… (truncated)`
      : text);
  };
  for (const subject of subjects) {
    switch (subject.kind) {
      case 'ownership':
        omittedDetailCount += subject.omittedCandidateCount;
        for (const candidate of subject.candidates) {
          // The owner already scoped these reasons to the actual identity rules.
          // A bound book's readable name need not match the generated name.
          add(`Worldbook "${label(candidate.worldbookName)}" ${candidate.nameTruncated ? "(name truncated)" : ''}: ${candidate.bound ? "Bound" : "Unbound"} to the current character; ${candidate.bindingCount} character binding records (${candidate.validBindingCount} readable), ${candidate.ledgerCount} installation records (${candidate.validLedgerCount} readable). ${candidate.reasons.map(reason => ownershipReasonLabels[reason]).join('；')}.`);
        }
        break;
      case 'entry-locator': {
        const scope = subject.sourceType === 'worldbook' ? "Main worldbook" : "Character Regex";
        const onlyCandidate = subject.candidates.length === 1 ? subject.candidates[0] : undefined;
        if (onlyCandidate?.sourceId === subject.expected.sourceId
          && matchesCardEntrySourceName(subject.sourceType, onlyCandidate.sourceName, subject.expected.sourceName)) {
          add(`${scope} "${label(onlyCandidate.sourceName)}": read position ${onlyCandidate.sourceIndex + 1}, ID ${label(onlyCandidate.sourceId)}.`);
          break;
        }
        add(`${scope} "${label(subject.expected.sourceName)}": expected ID ${label(subject.expected.sourceId)}; ${subject.candidates.length} candidates.`);
        for (const candidate of subject.candidates) {
          const idMatch = candidate.sourceId === subject.expected.sourceId;
          const nameMatch = matchesCardEntrySourceName(subject.sourceType, candidate.sourceName, subject.expected.sourceName);
          add(`Candidate "${label(subject.expected.sourceName)}": read position ${candidate.sourceIndex + 1}, name "${label(candidate.sourceName)}", ID ${label(candidate.sourceId)}; ID ${idMatch ? "Matches" : "Does not match"}, name ${nameMatch ? "Matches" : "Does not match"}.`);
        }
        break;
      }
      case 'extension':
        add(`Plugin ${label(subject.id)}: current version ${label(subject.version)}; required ${label(subject.versionRange)}.`);
        break;
      case 'regex-conflict':
        for (const name of subject.characterNames) {
          add(`Character Regex "${label(name)}" and ${subject.scope === 'global' ? "Global" : "Preset"} Regex "${label(subject.externalName)}" use the same ID ${label(subject.id)}.`);
        }
        break;
      case 'runtime':
        add(`Current SillyTavern version ${label(subject.version)}; supported range ${label(subject.versionRange)}.`);
        break;
    }
  }
  return { details, omittedDetailCount };
}

export function locatorDiagnosticTitle(
  subjects: readonly LocalPreviewDiagnosticSubjectV1[],
): string {
  const locators = subjects.filter((subject) => subject.kind === 'entry-locator');
  if (locators.length > 0 && locators.every(({ candidates }) => candidates.length === 1)) {
    return "Entry ID and name differ";
  }
  if (locators.length > 0 && locators.every(({ candidates }) => candidates.length > 1)) {
    return "Multiple candidate entries found";
  }
  return "Entry cannot be uniquely located";
}
