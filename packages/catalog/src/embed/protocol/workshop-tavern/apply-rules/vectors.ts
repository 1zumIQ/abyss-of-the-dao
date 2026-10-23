import type { WorkshopDymodRegexEntryV1 } from '@daoyuan/catalog/embed/protocol/workshop-dymod/contracts';
import { projectWorkshopDymodRegexToTavernV2 } from '@daoyuan/catalog/embed/protocol/workshop-dymod/tavern-projector';
import {
  formatWorkshopManagedEntryMarkerV1,
  workshopTavernObservedRegexSchemaV1,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernPlanReleaseV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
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
const base: WorkshopTavernUnrecordedLedgerRegexInputV1 = Object.freeze({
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
  WorkshopTavernUnrecordedLedgerRegexInputV1,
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
