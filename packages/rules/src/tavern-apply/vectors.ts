import type {
  WorkshopDymodRegexEntryV1,
  WorkshopDymodWorldbookEntryV1,
} from '@daoyuan/domain/dymod/contracts';
import {
  projectWorkshopDymodRegexToTavernV2,
  projectWorkshopDymodWorldbookToTavernV2,
} from '@daoyuan/rules/tavern-projection';
import {
  formatWorkshopManagedEntryMarkerV1,
  workshopTavernObservedRegexSchemaV1,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernObservedWorldbookEntryV2,
  type WorkshopTavernPlanReleaseV1,
} from '@daoyuan/domain/tavern';
import type {
  WorkshopTavernMarkerSourceInputV1,
  WorkshopTavernMarkerSourceRejectionV1,
} from './marker-source';
import type { WorkshopTavernPreservedLedgerRegexInputV1 } from './preserved-ledger-regex';
import type { WorkshopTavernRegistryReleaseIdentityV1 } from './registry-release';
import type {
  WorkshopTavernSignedRegexEvidenceV1,
  WorkshopTavernUnrecordedLedgerRegexInputV1,
  WorkshopTavernUnrecordedLedgerRegexRejectionV1,
} from './unrecorded-ledger-regex';

/**
 * Shared input → result cases for the apply rules. The kernel tests run every
 * vector; the Scripts host and the Workshop Worker each run named vectors end
 * to end through their adapters, so both sides follow one expected result.
 */
export type WorkshopTavernApplyRuleVectorV1<Input, Expected> = Readonly<{
  name: string;
  input: Input;
  expected: Expected;
}>;

export type WorkshopTavernUnrecordedLedgerRegexExpectedV1 =
  | Readonly<{ status: 'recorded-present' }>
  | Readonly<{ status: 'stand-in'; regexId: string }>
  | Readonly<{
    status: 'rejected';
    reason: WorkshopTavernUnrecordedLedgerRegexRejectionV1;
  }>;

const release: WorkshopTavernPlanReleaseV1 = Object.freeze({
  packageId: 'mod:vector_package',
  version: '1.0.0',
  artifactSha256: 'a'.repeat(64),
  releaseDocumentSha256: 'b'.repeat(64),
});
const entryId = 'entry_vector_regex';
const recordedRegexId = '0b9f3c1e-6a2d-4f8b-9c3e-1d2a3b4c5d6e';
const standInRegexId = '7c1e2d3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
const otherRegexId = '5d6e7f8a-9b0c-4d1e-a2f3-b4c5d6e7f8a9';
const signedPackage = Object.freeze({
  displayName: 'Vector package',
  type: 'mod' as const,
});
const signedRegex: WorkshopDymodRegexEntryV1 = {
  id: '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
  scriptName: 'Vector Regex',
  disabled: false,
  runOnEdit: false,
  findRegex: '/vector/gu',
  trimStrings: [],
  replaceString: 'signed replacement',
  placement: [2],
  substituteRegex: 0,
  minDepth: null,
  maxDepth: null,
  markdownOnly: false,
  promptOnly: false,
};
const marker = formatWorkshopManagedEntryMarkerV1({
  title: signedPackage.displayName,
  packageType: signedPackage.type,
  packageId: release.packageId,
  version: release.version,
  artifactSha256Prefix: release.artifactSha256.slice(0, 16),
  entryId,
});

function observed(
  id: string,
  scriptName = marker,
  content: WorkshopDymodRegexEntryV1 = signedRegex,
): WorkshopTavernObservedRegexV1 {
  return workshopTavernObservedRegexSchemaV1.parse({
    ...projectWorkshopDymodRegexToTavernV2(content, scriptName, id, true),
  });
}

const signed: WorkshopTavernSignedRegexEvidenceV1 = Object.freeze({
  release,
  package: signedPackage,
  entry: Object.freeze({ kind: 'regex', content: signedRegex }),
});
type UnrecordedRegexVectorInput = Omit<WorkshopTavernUnrecordedLedgerRegexInputV1, 'observedRegexIds' | 'regexByMarker'> & {
  observedRegexes: readonly WorkshopTavernObservedRegexV1[];
};
const base: UnrecordedRegexVectorInput = Object.freeze({
  release,
  entryId,
  recordedRegexId,
  ledgerRegexIds: new Set([recordedRegexId]),
  observedRegexes: Object.freeze([observed(standInRegexId)]),
  signed,
});

/** The unrecorded Ledger Regex fixture both sides can reuse. */
export const workshopTavernUnrecordedLedgerRegexFixtureV1 = Object.freeze({
  release,
  entryId,
  recordedRegexId,
  standInRegexId,
  marker,
  signedPackage,
  signedRegex,
});

export const workshopTavernUnrecordedLedgerRegexVectorsV1: readonly WorkshopTavernApplyRuleVectorV1<
  UnrecordedRegexVectorInput,
  WorkshopTavernUnrecordedLedgerRegexExpectedV1
>[] = Object.freeze([
  {
    name: 'recorded Regex present',
    input: { ...base, observedRegexes: [observed(recordedRegexId)] },
    expected: { status: 'recorded-present' },
  },
  {
    name: 'unique signed marker Regex',
    input: base,
    expected: { status: 'stand-in', regexId: standInRegexId },
  },
  {
    name: 'more than one marker Regex',
    input: {
      ...base,
      observedRegexes: [observed(standInRegexId), observed(otherRegexId)],
    },
    expected: { status: 'rejected', reason: 'marker-regex-ambiguous' },
  },
  {
    name: 'marker Regex owned by another entry',
    input: { ...base, ledgerRegexIds: new Set([recordedRegexId, standInRegexId]) },
    expected: { status: 'rejected', reason: 'marker-regex-owned' },
  },
  {
    name: 'edited body',
    input: {
      ...base,
      observedRegexes: [observed(standInRegexId, marker, {
        ...signedRegex,
        replaceString: 'edited after the split',
      })],
    },
    expected: { status: 'rejected', reason: 'marker-regex-not-signed' },
  },
  {
    name: 'retitled marker',
    input: {
      ...base,
      observedRegexes: [observed(
        standInRegexId,
        marker.replace(`[${signedPackage.displayName}]`, '[Edited title]'),
      )],
    },
    expected: { status: 'rejected', reason: 'marker-regex-absent' },
  },
  {
    name: 'release mismatch',
    input: {
      ...base,
      signed: {
        ...signed,
        release: { ...release, releaseDocumentSha256: 'c'.repeat(64) },
      },
    },
    expected: { status: 'rejected', reason: 'signed-release-mismatch' },
  },
  {
    name: 'no signed evidence',
    input: { ...base, signed: null },
    expected: { status: 'rejected', reason: 'signed-evidence-unavailable' },
  },
  {
    name: 'no signed Regex entry',
    input: { ...base, signed: { ...signed, entry: undefined } },
    expected: { status: 'rejected', reason: 'signed-regex-unavailable' },
  },
  {
    name: 'signed entry of another kind',
    input: { ...base, signed: { ...signed, entry: { kind: 'worldbook' } } },
    expected: { status: 'rejected', reason: 'signed-regex-unavailable' },
  },
]);

const registryRelease: WorkshopTavernRegistryReleaseIdentityV1 = Object.freeze({
  packageId: release.packageId,
  version: release.version,
  artifact: Object.freeze({ sha256: release.artifactSha256 }),
  releaseDocumentSha256: release.releaseDocumentSha256,
});

export const workshopTavernRegistryReleaseVectorsV1: readonly WorkshopTavernApplyRuleVectorV1<
  Readonly<{
    release: WorkshopTavernPlanReleaseV1;
    registryRelease: WorkshopTavernRegistryReleaseIdentityV1;
  }>,
  boolean
>[] = Object.freeze([
  {
    name: 'exact Registry release',
    input: { release, registryRelease },
    expected: true,
  },
  {
    name: 'another package',
    input: { release, registryRelease: { ...registryRelease, packageId: 'mod:vector_other' } },
    expected: false,
  },
  {
    name: 'another version',
    input: { release, registryRelease: { ...registryRelease, version: '1.0.1' } },
    expected: false,
  },
  {
    name: 'artifact mismatch',
    input: { release, registryRelease: { ...registryRelease, artifact: { sha256: 'd'.repeat(64) } } },
    expected: false,
  },
  {
    name: 'ReleaseDocument mismatch',
    input: { release, registryRelease: { ...registryRelease, releaseDocumentSha256: 'e'.repeat(64) } },
    expected: false,
  },
]);

export type WorkshopTavernMarkerSourceExpectedV1 =
  | Readonly<{ status: 'exact'; kind: 'regex'; regexId: string }>
  | Readonly<{ status: 'exact'; kind: 'worldbook'; uid: number }>
  | Readonly<{
    status: 'rejected';
    reason: WorkshopTavernMarkerSourceRejectionV1;
  }>;

const worldbookEntryId = 'entry_vector_worldbook';
const signedWorldbook: WorkshopDymodWorldbookEntryV1 = {
  id: 7,
  keys: [],
  secondary_keys: [],
  comment: '',
  content: 'Signed Worldbook content.',
  constant: false,
  selective: false,
  insertion_order: 100,
  enabled: true,
  position: 'before_char',
  use_regex: true,
  extensions: {
    position: 0,
    exclude_recursion: false,
    display_index: 0,
    probability: 100,
    useProbability: true,
    depth: 4,
    selectiveLogic: 0,
    outlet_name: '',
    group: '',
    group_override: false,
    group_weight: 100,
    prevent_recursion: false,
    delay_until_recursion: false,
    scan_depth: null,
    match_whole_words: null,
    use_group_scoring: false,
    case_sensitive: null,
    automation_id: '',
    role: 0,
    vectorized: false,
    sticky: null,
    cooldown: null,
    delay: null,
    match_persona_description: false,
    match_character_description: false,
    match_character_personality: false,
    match_character_depth_prompt: false,
    match_scenario: false,
    match_creator_notes: false,
    triggers: [],
    ignore_budget: false,
  },
};
const worldbookMarker = formatWorkshopManagedEntryMarkerV1({
  title: signedPackage.displayName,
  packageType: signedPackage.type,
  packageId: release.packageId,
  version: release.version,
  artifactSha256Prefix: release.artifactSha256.slice(0, 16),
  entryId: worldbookEntryId,
});

function observedWorldbookEntry(
  uid: number,
  name = worldbookMarker,
  content: WorkshopDymodWorldbookEntryV1 = signedWorldbook,
  enabled = true,
): WorkshopTavernObservedWorldbookEntryV2 {
  return { ...projectWorkshopDymodWorldbookToTavernV2(content, name, enabled), uid };
}

type MarkerSourceVectorInputV1 = Omit<WorkshopTavernMarkerSourceInputV1<
  WorkshopTavernObservedRegexV1,
  WorkshopTavernObservedWorldbookEntryV2
>, 'regexByMarker' | 'worldbookByMarker'> & Readonly<{
  observedRegexes: readonly WorkshopTavernObservedRegexV1[];
  observedWorldbookEntries: readonly WorkshopTavernObservedWorldbookEntryV2[];
}>;

const markerRegex: MarkerSourceVectorInputV1 = Object.freeze({
  release,
  package: signedPackage,
  entryId,
  signed: Object.freeze({ kind: 'regex', content: signedRegex }),
  observedRegexes: Object.freeze([observed(standInRegexId)]),
  observedWorldbookEntries: Object.freeze([]),
});
const markerWorldbook: MarkerSourceVectorInputV1 = Object.freeze({
  ...markerRegex,
  entryId: worldbookEntryId,
  signed: Object.freeze({
    kind: 'worldbook',
    content: Object.freeze({ worldbook: signedWorldbook }),
  }),
  observedRegexes: Object.freeze([]),
  observedWorldbookEntries: Object.freeze([observedWorldbookEntry(11)]),
});

export const workshopTavernMarkerSourceVectorsV1: readonly WorkshopTavernApplyRuleVectorV1<
  MarkerSourceVectorInputV1,
  WorkshopTavernMarkerSourceExpectedV1
>[] = Object.freeze([
  {
    name: 'exact marker Regex',
    input: markerRegex,
    expected: { status: 'exact', kind: 'regex', regexId: standInRegexId },
  },
  {
    name: 'disabled exact marker Regex',
    input: {
      ...markerRegex,
      observedRegexes: [{ ...observed(standInRegexId), enabled: false }],
    },
    expected: { status: 'exact', kind: 'regex', regexId: standInRegexId },
  },
  {
    name: 'edited marker Regex',
    input: {
      ...markerRegex,
      observedRegexes: [observed(standInRegexId, marker, {
        ...signedRegex,
        replaceString: 'edited locally',
      })],
    },
    expected: { status: 'rejected', reason: 'marker-source-not-signed' },
  },
  {
    name: 'retitled marker Regex',
    input: {
      ...markerRegex,
      observedRegexes: [observed(
        standInRegexId,
        marker.replace(`[${signedPackage.displayName}]`, '[Edited title]'),
      )],
    },
    expected: { status: 'rejected', reason: 'marker-source-absent' },
  },
  {
    name: 'more than one marker Regex',
    input: {
      ...markerRegex,
      observedRegexes: [observed(standInRegexId), observed(otherRegexId)],
    },
    expected: { status: 'rejected', reason: 'marker-source-ambiguous' },
  },
  {
    name: 'exact marker Worldbook entry',
    input: markerWorldbook,
    expected: { status: 'exact', kind: 'worldbook', uid: 11 },
  },
  {
    name: 'disabled exact marker Worldbook entry',
    input: {
      ...markerWorldbook,
      observedWorldbookEntries: [
        observedWorldbookEntry(11, worldbookMarker, signedWorldbook, false),
      ],
    },
    expected: { status: 'exact', kind: 'worldbook', uid: 11 },
  },
  {
    name: 'edited marker Worldbook entry',
    input: {
      ...markerWorldbook,
      observedWorldbookEntries: [observedWorldbookEntry(11, worldbookMarker, {
        ...signedWorldbook,
        content: 'Edited locally.',
      })],
    },
    expected: { status: 'rejected', reason: 'marker-source-not-signed' },
  },
  {
    name: 'no marker Worldbook entry',
    input: { ...markerWorldbook, observedWorldbookEntries: [] },
    expected: { status: 'rejected', reason: 'marker-source-absent' },
  },
  {
    name: 'more than one marker Worldbook entry',
    input: {
      ...markerWorldbook,
      observedWorldbookEntries: [
        observedWorldbookEntry(11),
        observedWorldbookEntry(12),
      ],
    },
    expected: { status: 'rejected', reason: 'marker-source-ambiguous' },
  },
]);

const preserved: WorkshopTavernPreservedLedgerRegexInputV1 = Object.freeze({
  release,
  installed: release,
  recordedRegexId,
  currentRegexId: recordedRegexId,
});

export const workshopTavernPreservedLedgerRegexVectorsV1: readonly WorkshopTavernApplyRuleVectorV1<
  WorkshopTavernPreservedLedgerRegexInputV1,
  boolean
>[] = Object.freeze([
  {
    name: 'recorded Regex preserved',
    input: preserved,
    expected: true,
  },
  {
    name: 'another Regex preserved',
    input: { ...preserved, currentRegexId: standInRegexId },
    expected: false,
  },
  {
    name: 'no current Regex',
    input: { ...preserved, currentRegexId: null },
    expected: false,
  },
  {
    name: 'Ledger records no Regex',
    input: { ...preserved, recordedRegexId: null, currentRegexId: standInRegexId },
    expected: true,
  },
  {
    name: 'Ledger records another release',
    input: {
      ...preserved,
      installed: { ...release, version: '0.9.0' },
      currentRegexId: standInRegexId,
    },
    expected: true,
  },
  {
    name: 'no Ledger package',
    input: { ...preserved, installed: undefined, currentRegexId: standInRegexId },
    expected: true,
  },
]);

/** The first injection slot and primary UIDs on a 5.7.0 installation, after local edits. */
export const installedInjectionEdits = [
  { name: 'edited slot', slot: { replaceString: 'Local' }, failure: 'replacement-patch-invalid' },
  { name: 'renamed slot', slot: { scriptName: 'Local' }, failure: 'replacement-target-unavailable' },
  { name: 'deleted slot', slot: null, failure: 'replacement-target-unavailable' },
  { name: 'edited controller', uid: 93, entry: { content: 'Local' }, failure: 'replacement-patch-invalid' },
  { name: 'edited second controller', uid: 155, entry: { content: 'Local' }, failure: 'replacement-patch-invalid' },
  { name: 'broken directory', uid: 36, entry: { content: 'Local' }, failure: 'replacement-patch-invalid' },
  { name: 'broken immortal directory', uid: 5, entry: { content: 'Local' }, failure: 'replacement-patch-invalid' },
  { name: 'renamed directory', uid: 36, entry: { name: 'Local' }, failure: 'replacement-target-unavailable' },
  { name: 'renamed unchanged DLC member', uid: 293, entry: { name: 'Local' }, failure: 'replacement-target-unavailable' },
] as const;
