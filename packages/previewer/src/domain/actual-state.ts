import { normalizeReleaseRelations } from '@daoyuan/domain/resolution/historical-relations';
import { injectionForCard, installedBuiltinDlcsOn, workshopPackageTypeOf, type WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import type { ReadonlyData } from '@daoyuan/schema/deep-freeze';
import type { WorkshopEntryPatchJson, WorkshopEntryPatchTarget } from '@daoyuan/domain/entry-patch';
import {
  workshopTavernReleaseCoordinateKeyV1,
  workshopTavernOwnershipEvidenceSchema,
  type WorkshopTavernInstallationOwnership,
  type WorkshopTavernRegexExecutionV1,
  type WorkshopTavernOwnershipEvidence,
  type WorkshopTavernScriptExecutionV1,
  type WorkshopTavernSnapshotCoverageV2,
  type WorkshopTavernSnapshotNoticeCode,
  type WorkshopTavernSnapshotUnusableItemV1,
} from '@daoyuan/domain/tavern';
import { DAOYUAN_CORE_ID, type CardBuiltinEntry, type CardEntryGroup } from '@daoyuan/domain/card-manifest';
import { workshopEntriesById, type WorkshopInstallableEntryKind } from '@daoyuan/domain/entry-content/facts';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  workshopCharacterPoolLegacyReplaceStrings,
  isWorkshopCharacterPoolLegacyBody,
  workshopCharacterPoolFindRegex,
} from '@daoyuan/domain/tavern/character-regex-contract';


import type {
  LocalCardManifestBindingDiagnostic,
  LocalCardManifestLocatorEvidenceV1,
  LocalCardManifestBindingV1,
  LocalManagedEntryBindingStatus,
} from './card-manifest-binding';
import { compareLocalPreviewCoreContent } from './core-originals';
import { deepFreezeLocalPreviewValue } from './deep-freeze';
import {
  localPreviewReplacementEffectiveDefaults,
  localPreviewReplacementTargetKey,
  type LocalPreviewReplacementAnalysis,
} from './replacements';
import {
  capturedInstallationIndex,
  installedEntrySourceKindV1,
  matchesInstalledRelease,
  recognizedReleasesByPackage,
  installedPackageReleaseRecognitionDiagnosticCodes,
  installedPackageReleaseRecognitionDiagnosticEffects,
  type InstalledPackageRecognitionV1,
  type InstalledPackageReleaseRecognitionDiagnosticCode,
  type InstalledPackageReleaseRecognitionStatus,
  type InstalledPackageMarkerSourceV1,
  type InstalledPackageReleaseRecognitionV1,
} from './installed-package-recognition';
import {
  resolveLocalEntryEffectiveEnabledV1,
  resolveLocalRegexEffectiveEnabledV1,
  type LocalSnapshotV1,
} from './local-snapshot';
import { matchesInstalledContent } from './installed-content';
import { previewerEntryKind, previewerEntrySource } from './kinds';
import {
  hydratedReleaseLookup,
  previewReleaseEntries,
  type HydratedReleaseDocumentClosureV1,
  type HydratedReleaseDocumentV1,
} from './release-document-closure';

// Kept as this module's export; modules it imports take it from './deep-freeze'.
export { deepFreezeLocalPreviewValue };
export { workshopTavernInstallationOwnershipSchemaV1 } from '@daoyuan/domain/tavern';

export const localPreviewOwnershipReasonsV1 =
  workshopTavernOwnershipEvidenceSchema.shape.candidates.element.shape.reasons.element.options;

export const localPreviewActualDiagnosticCodes = [
  'CARD_MANIFEST_NAME_MISMATCH',
  'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED',
  'CARD_MANIFEST_ENTRY_RECURSION_DELAY_CLEARED',
  'CARD_MANIFEST_ENTRY_TAVERN_OBSERVABLE_HASH_MISSING',
  'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS',
  'CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED',
  'CARD_MANIFEST_ENTRY_ENABLED_INVALID',
  ...installedPackageReleaseRecognitionDiagnosticCodes,
  'PACKAGE_RELEASE_DOCUMENT_MISSING',
  'PACKAGE_RELEASE_ENTRY_MISSING',
  'PACKAGE_RELEASE_ENTRY_UNEXPECTED',
  'PACKAGE_RELEASE_ENTRY_KIND_MISMATCH',
  'PACKAGE_RELEASE_ENTRY_ENABLED_INVALID',
  'PACKAGE_RELEASE_WITHDRAWN_UNVERIFIED',
  'PACKAGE_RELEASE_INELIGIBLE',
  'TAVERN_HOST_INCOMPATIBLE',
  'TAVERN_COMPONENT_SELECTION_INVALID',
  'TAVERN_INSTALLATION_DRIFT',
  'TAVERN_UNMANAGED_WORLDBOOK_ENTRIES',
  'TAVERN_COMPONENT_SELECTION_RESET',
  'TAVERN_INSTALLATION_RECOVERY_REQUIRED',
  'TAVERN_ORPHAN_BINDING_MARKER',
  'TAVERN_OWNERSHIP_AMBIGUOUS',
  'TAVERN_PRIMARY_WORLDBOOK_UNREADABLE',
  'TAVERN_RESOURCE_LIMIT_EXCEEDED',
  'TAVERN_THIRD_PARTY_ENTRIES_SKIPPED',
  'TAVERN_THIRD_PARTY_REGEXES_SKIPPED',
  'TAVERN_THIRD_PARTY_EXTERNAL_REGEXES_SKIPPED',
  'TAVERN_CAPTURE_NOTICE_UNRECOGNIZED',
  'TAVERN_THIRD_PARTY_SCRIPTS_UNREADABLE',
  'TAVERN_PRIMARY_WORLDBOOK_MISSING',
  'TAVERN_EXTENSION_MISSING',
  'TAVERN_EXTENSION_DISABLED',
  'TAVERN_EXTENSION_VERSION_UNSUPPORTED',
  'TAVERN_RUNTIME_VERSION_UNVERIFIED',
  'TAVERN_RUNTIME_VERSION_UNSUPPORTED',
  'TAVERN_REGEX_EXTENSION_DISABLED',
  'TAVERN_CHARACTER_REGEX_NOT_ALLOWED',
  'TAVERN_EXTERNAL_REGEX_ID_CONFLICT',
  'TAVERN_CHARACTER_SCRIPTS_DISABLED',
  'TAVERN_SCRIPT_ACTIVATION_UNCONFIRMED',
] as const;

export type LocalPreviewActualDiagnosticCode =
  typeof localPreviewActualDiagnosticCodes[number];

export type LocalPreviewActualDiagnosticEffect =
  | 'warning'
  | 'blocking'
  | 'no-verdict';

/** Safe local evidence; bodies, hashes, and raw snapshots never enter diagnostics. */
export type LocalPreviewDiagnosticSubjectV1 =
  | (Readonly<{ kind: 'ownership' }> & WorkshopTavernOwnershipEvidence)
  | (Readonly<{ kind: 'entry-locator' }> & LocalCardManifestLocatorEvidenceV1)
  | Readonly<{
    kind: 'extension';
    id: string;
    version: string | null;
    versionRange: string;
  }>
  | Readonly<{
    kind: 'regex-conflict';
    id: string;
    /** Null for a character Regex whose stored name could not be read. */
    characterNames: readonly (string | null)[];
    /** Null when the external item's stored name could not be read. */
    externalName: string | null;
    scope: 'global' | 'preset';
  }>
  | Readonly<{ kind: 'runtime'; version: string; versionRange: string }>
  /** A historical release that conflicts with card components cannot be installed. */
  | Readonly<{
    kind: 'release-ineligible';
    packageId: string;
    version: string;
    componentIds: readonly string[];
  }>
  | Readonly<{
    kind: 'third-party-entries';
    entries: readonly Readonly<{ uid: number | null; name: string | null }>[];
    omittedCount: number;
  }>;

export type LocalPreviewActualDiagnosticV1 = Readonly<{
  code: LocalPreviewActualDiagnosticCode;
  effect: LocalPreviewActualDiagnosticEffect;
  subjects?: readonly LocalPreviewDiagnosticSubjectV1[];
}>;

export type LocalPreviewManagedEntryKindV1 =
  | CardBuiltinEntry['kind']
  | WorkshopInstallableEntryKind
  | 'unknown';

export type LocalPreviewActualEntryV1 = Readonly<{
  entryId: string;
  kind: LocalPreviewManagedEntryKindV1;
  enabled: boolean | null;
  effectiveEnabled: boolean | null;
  defaultEnabled: boolean | null;
  /** Retained when an installed patch overrides a built-in default, for removal. */
  publishedDefaultEnabled?: boolean;
  bindingStatus:
    | LocalManagedEntryBindingStatus
    | 'recognized'
    | 'unverified-withdrawn'
    | 'unverified';
  diagnostics: readonly LocalPreviewActualDiagnosticV1[];
}>;

/**
 * A named set of built-in entries a player browses and switches together.
 * Card data only: it owns nothing, is never persisted and never resolved.
 */
export type LocalPreviewEntryGroupV1 = ReadonlyData<CardEntryGroup>;

/**
 * The exact card and its primary-book bindings. Bundled entries keep their
 * physical stable IDs and native switches under a different logical owner.
 */
export type LocalPreviewActualCoreV1 = Readonly<{
  kind: 'core';
  id: typeof DAOYUAN_CORE_ID;
  version: string;
  entries: readonly LocalPreviewActualEntryV1[];
  entryGroups: readonly LocalPreviewEntryGroupV1[];
  /** Physical switches stay in the primary book when a bundle owns the entry. */
  bundleOwners?: Readonly<Record<string, WorkshopEntryPatchTarget>>;
  installedBuiltinDlcs?: readonly string[];
  /** The installed built-ins that only a dependency requires. */
  automaticBuiltinDlcs?: readonly string[];
  diagnostics: readonly LocalPreviewActualDiagnosticV1[];
}>;

/** Replacement identities follow the logical owner even for a native switch. */
export function localPreviewEntryTarget(
  core: LocalPreviewActualCoreV1 | null | undefined,
  packageId: string,
  entryId: string,
): WorkshopEntryPatchTarget {
  return (packageId === core?.id && core.bundleOwners?.[entryId]) || { packageId, entryId };
}

type LocalPreviewObservedPackageReleaseV1 = Readonly<{
  version: string;
  artifactSha256: string | null;
  availability: InstalledPackageReleaseRecognitionStatus;
}>;

export type LocalPreviewActualPackageV1 = Readonly<{
  kind: 'package';
  id: string;
  packageType: WorkshopPackageType;
  installationOwnership: WorkshopTavernInstallationOwnership;
  /** Null when one package has contradictory release observations. */
  selectedRelease: LocalPreviewObservedPackageReleaseV1 | null;
  observedReleases: readonly LocalPreviewObservedPackageReleaseV1[];
  entries: readonly LocalPreviewActualEntryV1[];
  diagnostics: readonly LocalPreviewActualDiagnosticV1[];
}>;

export type LocalPreviewActualStateV1 = Readonly<{
  coverage: WorkshopTavernSnapshotCoverageV2;
  /** Captured host execution gates; null for ordinary imported card files. */
  regexExecution: WorkshopTavernRegexExecutionV1 | null;
  /** Helper's character master switch; null for imported card files. */
  scriptExecution: WorkshopTavernScriptExecutionV1 | null;
  cardContext: 'exact' | 'unsupported-card';
  coreVersion: string | null;
  cardManifestHash: string | null;
  closureStatus:
    | 'complete'
    | 'not-hydrated'
    | 'incomplete'
    | 'unverified-withdrawn';
  /** The exact card's single core; null for an unsupported card. */
  core: LocalPreviewActualCoreV1 | null;
  packages: readonly LocalPreviewActualPackageV1[];
  diagnostics: readonly LocalPreviewActualDiagnosticV1[];
}>;

/** An absent Ledger choice preserves the exact card's initial membership. */
export function installedCardBundles(core: LocalPreviewActualCoreV1) {
  return core.installedBuiltinDlcs ?? [...new Set(Object.values(core.bundleOwners ?? {}).map(owner => owner.packageId))];
}

export const localPreviewActualDiagnosticEffectsV1 = {
  CARD_MANIFEST_NAME_MISMATCH: 'no-verdict',
  CARD_MANIFEST_ENTRY_CONTENT_MODIFIED: 'warning',
  CARD_MANIFEST_ENTRY_RECURSION_DELAY_CLEARED: 'warning',
  CARD_MANIFEST_ENTRY_TAVERN_OBSERVABLE_HASH_MISSING: 'warning',
  CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS: 'warning',
  CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED: 'warning',
  CARD_MANIFEST_ENTRY_ENABLED_INVALID: 'warning',
  ...installedPackageReleaseRecognitionDiagnosticEffects,
  PACKAGE_RELEASE_DOCUMENT_MISSING: 'no-verdict',
  PACKAGE_RELEASE_ENTRY_MISSING: 'blocking',
  PACKAGE_RELEASE_ENTRY_UNEXPECTED: 'blocking',
  PACKAGE_RELEASE_ENTRY_KIND_MISMATCH: 'blocking',
  PACKAGE_RELEASE_ENTRY_ENABLED_INVALID: 'blocking',
  PACKAGE_RELEASE_WITHDRAWN_UNVERIFIED: 'no-verdict',
  // Shown as such, its observed inventory kept; it blocks apply until it is
  // removed or upgraded to an eligible release.
  PACKAGE_RELEASE_INELIGIBLE: 'blocking',
  TAVERN_HOST_INCOMPATIBLE: 'blocking',
  // An earlier host's selection sidecar is never read: its notices only warn.
  TAVERN_COMPONENT_SELECTION_INVALID: 'warning',
  TAVERN_INSTALLATION_DRIFT: 'blocking',
  TAVERN_UNMANAGED_WORLDBOOK_ENTRIES: 'blocking',
  TAVERN_COMPONENT_SELECTION_RESET: 'warning',
  TAVERN_INSTALLATION_RECOVERY_REQUIRED: 'warning',
  TAVERN_ORPHAN_BINDING_MARKER: 'warning',
  TAVERN_OWNERSHIP_AMBIGUOUS: 'blocking',
  TAVERN_PRIMARY_WORLDBOOK_UNREADABLE: 'blocking',
  TAVERN_RESOURCE_LIMIT_EXCEEDED: 'blocking',
  TAVERN_THIRD_PARTY_ENTRIES_SKIPPED: 'warning',
  TAVERN_THIRD_PARTY_REGEXES_SKIPPED: 'warning',
  TAVERN_THIRD_PARTY_EXTERNAL_REGEXES_SKIPPED: 'warning',
  TAVERN_CAPTURE_NOTICE_UNRECOGNIZED: 'warning',
  TAVERN_THIRD_PARTY_SCRIPTS_UNREADABLE: 'warning',
  TAVERN_PRIMARY_WORLDBOOK_MISSING: 'warning',
  TAVERN_EXTENSION_MISSING: 'blocking',
  TAVERN_EXTENSION_DISABLED: 'blocking',
  TAVERN_EXTENSION_VERSION_UNSUPPORTED: 'blocking',
  TAVERN_RUNTIME_VERSION_UNVERIFIED: 'blocking',
  TAVERN_RUNTIME_VERSION_UNSUPPORTED: 'blocking',
  TAVERN_REGEX_EXTENSION_DISABLED: 'warning',
  TAVERN_CHARACTER_REGEX_NOT_ALLOWED: 'warning',
  TAVERN_EXTERNAL_REGEX_ID_CONFLICT: 'warning',
  TAVERN_CHARACTER_SCRIPTS_DISABLED: 'warning',
  TAVERN_SCRIPT_ACTIVATION_UNCONFIRMED: 'warning',
} as const satisfies Readonly<Record<
  LocalPreviewActualDiagnosticCode,
  LocalPreviewActualDiagnosticEffect
>>;

const actualDiagnosticOrder = new Map(
  localPreviewActualDiagnosticCodes.map((code, index) => [code, index] as const),
);

function diagnostic(
  code: LocalPreviewActualDiagnosticCode,
  subjects: readonly LocalPreviewDiagnosticSubjectV1[] = [],
): LocalPreviewActualDiagnosticV1 {
  return Object.freeze({
    code,
    effect: localPreviewActualDiagnosticEffectsV1[code],
    ...(subjects.length === 0 ? {} : { subjects: Object.freeze(subjects) }),
  });
}

function stableDiagnostics(
  values: Iterable<LocalPreviewActualDiagnosticCode | LocalPreviewActualDiagnosticV1>,
): readonly LocalPreviewActualDiagnosticV1[] {
  const subjectsByCode = new Map<
    LocalPreviewActualDiagnosticCode,
    Map<string | LocalPreviewDiagnosticSubjectV1, LocalPreviewDiagnosticSubjectV1>
  >();
  for (const value of values) {
    const code = typeof value === 'string' ? value : value.code;
    const subjects = subjectsByCode.get(code) ?? new Map<
      string | LocalPreviewDiagnosticSubjectV1, LocalPreviewDiagnosticSubjectV1
    >();
    if (typeof value !== 'string') {
      for (const subject of value.subjects ?? []) {
        // One binding owns each entry; core and global views reuse its evidence.
        subjects.set(subject.kind === 'entry-locator' ? subject.entryId : subject, subject);
      }
    }
    subjectsByCode.set(code, subjects);
  }
  return Object.freeze([...subjectsByCode.entries()]
    .sort(([left], [right]) => (
      actualDiagnosticOrder.get(left)! - actualDiagnosticOrder.get(right)!
    ))
    .map(([code, subjects]) => diagnostic(code, [...subjects.values()])));
}

function cardDiagnostic(
  value: LocalCardManifestBindingDiagnostic,
): LocalPreviewActualDiagnosticV1 {
  return diagnostic(value.code, value.locatorEvidence === undefined ? [] : [
    Object.freeze({ kind: 'entry-locator', ...value.locatorEvidence }),
  ]);
}

function recognitionDiagnosticCode(
  code: InstalledPackageReleaseRecognitionDiagnosticCode,
): LocalPreviewActualDiagnosticCode {
  return code;
}

function effectiveEntryEnabled(
  snapshot: LocalSnapshotV1,
  kind: LocalPreviewManagedEntryKindV1,
  enabled: boolean | null,
): boolean | null {
  return resolveLocalEntryEffectiveEnabledV1(kind, enabled, snapshot.environment);
}

export const localPreviewRuntimeStatuses = ['enabled', 'mixed', 'disabled', 'unknown'] as const;
export type LocalPreviewRuntimeStatusV1 = typeof localPreviewRuntimeStatuses[number];

/** Runtime activation prefers host-gated switches over raw entry switches. */
export function localPreviewRuntimeStatusV1(
  entries: readonly Readonly<{
    effectiveEnabled: boolean | null;
  }>[],
): LocalPreviewRuntimeStatusV1 {
  const switches = entries.map(({ effectiveEnabled }) => effectiveEnabled);
  if (switches.length === 0 || switches.some((enabled) => enabled === null)) {
    return 'unknown';
  }
  if (switches.every((enabled) => enabled === true)) return 'enabled';
  if (switches.every((enabled) => enabled === false)) return 'disabled';
  return 'mixed';
}

function coreState(
  binding: LocalCardManifestBindingV1,
  snapshot: LocalSnapshotV1,
  replacements: LocalPreviewReplacementAnalysis | null,
  verifiedOriginals: ReadonlyMap<string, WorkshopEntryPatchJson> | undefined,
  defaults: ReadonlyMap<string, boolean> | undefined,
): LocalPreviewActualCoreV1 | null {
  if (binding.status !== 'exact') return null;
  const bindings = workshopEntriesById(binding.entries);
  const owners: Record<string, WorkshopEntryPatchTarget> = {};
  for (const { packageId, memberEntryIds } of binding.manifest.preinstalledDlcs ?? []) {
    for (const entryId of memberEntryIds) owners[entryId] = { packageId, entryId };
  }
  const expected = new Map(replacements?.targets.map(target => (
    [localPreviewReplacementTargetKey(target.target), target] as const
  )));
  let legacyPoolDetected = false;
  const entries = Object.freeze([...binding.manifest.entries]
    .sort((left, right) => compareUtf16CodeUnits(left.entryId, right.entryId))
    .map((definition): LocalPreviewActualEntryV1 => {
      const localBinding = bindings.get(definition.entryId);
      let bindingStatus: LocalPreviewActualEntryV1['bindingStatus'] = localBinding?.status ?? 'unmatched';
      let diagnostics = localBinding?.diagnostics.map(cardDiagnostic)
        ?? [diagnostic('CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED')];
      // An installed in-place replacement is judged against the content its
      // providers expect: a valid combination of patches is never a local edit.
      const target = owners[definition.entryId] ?? { packageId: DAOYUAN_CORE_ID, entryId: definition.entryId };
      const replacement = expected.get(localPreviewReplacementTargetKey(target));
      // The full source hash remains the admission check. It also covers
      // runtime fields that are outside a script's installed behavior.
      const expectedBody = replacement !== undefined ? replacement.content
        : definition.kind === 'script' && localBinding?.status === 'modified'
          ? verifiedOriginals?.get(definition.entryId) ?? null
          : undefined;
      if (expectedBody !== undefined && localBinding && localBinding.sourceIndex !== null) {
        const comparison = expectedBody === null
          ? null
          : compareLocalPreviewCoreContent(definition, snapshot, localBinding.sourceIndex, expectedBody);
        const others = diagnostics.filter(({ code }) => (
          code !== 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED'
          && code !== 'CARD_MANIFEST_ENTRY_RECURSION_DELAY_CLEARED'
          && code !== 'CARD_MANIFEST_ENTRY_TAVERN_OBSERVABLE_HASH_MISSING'
        ));
        const legacyPoolTemplate = comparison === 'modified'
          && replacement !== undefined
          && replacement.declarations.some(({ packageId }) => packageId === 'dlc:daoyuan.workshop_character_pool')
          && (() => {
            const slot = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.findIndex(
              member => member.sourceEntryId === definition.entryId,
            );
            if (slot < 0) return false;
            const replaceStrings = workshopCharacterPoolLegacyReplaceStrings(replacement.ownerVersion, slot);
            return replaceStrings.some(replaceString => {
              const candidate = { ...replacement.content, replaceString };
              return compareLocalPreviewCoreContent(definition, snapshot, localBinding.sourceIndex!, candidate) === 'exact';
            });
          })();
        if (matchesInstalledContent(comparison) || legacyPoolTemplate) {
          bindingStatus = 'exact';
          diagnostics = others;
        } else if (comparison === 'modified') {
          bindingStatus = 'modified';
          diagnostics = [...others, diagnostic('CARD_MANIFEST_ENTRY_CONTENT_MODIFIED')];
        } else {
          bindingStatus = 'unverified';
          diagnostics = others;
        }
      } else if (
        replacement === undefined
        && definition.kind === 'regex'
        && localBinding?.status === 'modified'
        && localBinding.sourceIndex !== null
      ) {
        const slot = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.findIndex(
          member => member.sourceEntryId === definition.entryId,
        );
        const original = slot >= 0
          ? verifiedOriginals?.get(definition.entryId) ?? previewerEntryKind('regex').core?.original(definition, null)
          : null;
        const originalObject = typeof original === 'object' && original !== null && !Array.isArray(original)
          ? original as Record<string, unknown> : null;
        const originalFindRegex = originalObject && typeof originalObject.findRegex === 'string'
          ? originalObject.findRegex : undefined;
        const legacy = slot >= 0 && originalObject !== null
          && workshopCharacterPoolLegacyReplaceStrings(binding.coreVersion, slot).some(replaceString => (
            [originalFindRegex, workshopCharacterPoolFindRegex(WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[slot]!.slot)]
              .filter((value): value is string => value !== undefined)
              .some(findRegex => isWorkshopCharacterPoolLegacyBody(
                binding.coreVersion,
                slot,
                { ...originalObject, findRegex, replaceString },
                originalFindRegex,
              ) && compareLocalPreviewCoreContent(
                definition,
                snapshot,
                localBinding.sourceIndex!,
                { ...originalObject, findRegex, replaceString },
              ) === 'exact')
          ));
        if (legacy) {
          legacyPoolDetected = true;
          bindingStatus = 'exact';
          diagnostics = diagnostics.filter(({ code }) => code !== 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED');
        }
      }
      const enabled = localBinding?.enabled ?? null;
      const patchedDefault = replacement && defaults?.get(localPreviewReplacementTargetKey(replacement.target));
      return Object.freeze({
        entryId: definition.entryId,
        kind: definition.kind,
        enabled,
        effectiveEnabled: effectiveEntryEnabled(snapshot, definition.kind, enabled),
        defaultEnabled: patchedDefault ?? definition.defaultEnabled,
        ...(patchedDefault === undefined ? {} : { publishedDefaultEnabled: definition.defaultEnabled }),
        bindingStatus,
        diagnostics: stableDiagnostics(diagnostics),
      });
    }));
  const memberIds = new Set(entries.map(({ entryId }) => entryId));
  const installation = snapshot.tavern?.installation;
  const recorded = installation?.installedBuiltinDlcs;
  const recordedOn = installation?.coreVersion;
  const injection = injectionForCard(binding.coreVersion);
  const installed = recorded && recordedOn
    ? installedBuiltinDlcsOn(binding.coreVersion, recorded, recordedOn)
    : legacyPoolDetected && injection
      ? [...new Set([...Object.values(owners).map(owner => owner.packageId), injection.packageId])]
        .sort(compareUtf16CodeUnits)
      : undefined;
  const automatic = installation?.automaticBuiltinDlcs?.filter(id => installed?.includes(id));
  return Object.freeze({
    kind: 'core',
    id: DAOYUAN_CORE_ID,
    version: binding.coreVersion,
    entries,
    ...(Object.keys(owners).length && { bundleOwners: owners }),
    ...((Object.keys(owners).length || injectionForCard(binding.coreVersion)) && {
      installedBuiltinDlcs: installed,
      ...(automatic?.length && { automaticBuiltinDlcs: automatic }),
    }),
    entryGroups: Object.freeze(binding.manifest.entryGroups.map(group => Object.freeze({
      ...group,
      memberEntryIds: Object.freeze(group.memberEntryIds.filter((entryId) => memberIds.has(entryId))),
    }))),
    diagnostics: stableDiagnostics(entries.flatMap(({ diagnostics }) => diagnostics)),
  });
}

/** The ineligibility of one exact historical release, or null when it is eligible. */
function releaseIneligibility(
  packageId: string,
  version: string,
  hydrated: HydratedReleaseDocumentV1, coreVersion?: string,
): LocalPreviewActualDiagnosticV1 | null {
  const { ineligibleComponentIds } = normalizeReleaseRelations(hydrated.document, coreVersion ? { coreVersion } : undefined);
  return ineligibleComponentIds.length === 0 ? null : diagnostic('PACKAGE_RELEASE_INELIGIBLE', [Object.freeze({
    kind: 'release-ineligible' as const,
    packageId,
    version,
    componentIds: Object.freeze([...ineligibleComponentIds]),
  })]);
}

function localSourceActivation(
  snapshot: LocalSnapshotV1,
  source: InstalledPackageMarkerSourceV1,
): Readonly<{
  enabled: boolean | null;
  effectiveEnabled: boolean | null;
}> {
  const projection = previewerEntrySource(source.kind).projections(snapshot)[source.sourceIndex];
  const enabled = projection?.enabled ?? null;
  return Object.freeze({
    enabled,
    effectiveEnabled: resolveLocalEntryEffectiveEnabledV1(
      source.kind,
      enabled,
      snapshot.environment,
    ),
  });
}

function verifiedPackageEntries(
  snapshot: LocalSnapshotV1,
  recognition: InstalledPackageReleaseRecognitionV1 | undefined,
  hydrated: HydratedReleaseDocumentV1,
  recoverableMissing = false,
  defaults?: ReadonlyMap<string, boolean>,
): Readonly<{
  entries: readonly LocalPreviewActualEntryV1[];
  diagnosticCodes: readonly LocalPreviewActualDiagnosticCode[];
}> {
  const claims = recognition && capturedInstallationIndex(snapshot).physicalEntries(recognition).claims;
  let unused = claims?.size ?? 0;
  const diagnosticCodes: LocalPreviewActualDiagnosticCode[] = [];
  const entries = Object.freeze(previewReleaseEntries(hydrated.document).installable
    .map(([entryId, definition]): LocalPreviewActualEntryV1 => {
      const claim = claims?.get(entryId);
      if (claim) unused--;
      const entryDiagnostics: LocalPreviewActualDiagnosticCode[] = [];
      let enabled: boolean | null = null;
      let effectiveEnabled: boolean | null = null;
      if (!claim) {
        const unreadable = previewerEntrySource(installedEntrySourceKindV1(definition.type)).unreadable?.(snapshot) ?? false;
        if (!recoverableMissing && !unreadable) {
          entryDiagnostics.push('PACKAGE_RELEASE_ENTRY_MISSING');
        }
      } else if (
        claim.sources.length !== 1
        || claim.sources[0]?.kind !== installedEntrySourceKindV1(definition.type)
      ) {
        entryDiagnostics.push('PACKAGE_RELEASE_ENTRY_KIND_MISMATCH');
      } else {
        const activation = localSourceActivation(snapshot, claim.sources[0]);
        enabled = activation.enabled;
        effectiveEnabled = activation.effectiveEnabled;
        if (enabled === null) {
          entryDiagnostics.push('PACKAGE_RELEASE_ENTRY_ENABLED_INVALID');
        }
      }
      diagnosticCodes.push(...entryDiagnostics);
      return Object.freeze({
        entryId,
        kind: definition.type,
        enabled,
        effectiveEnabled,
        defaultEnabled: defaults?.get(localPreviewReplacementTargetKey({ packageId: hydrated.packageId, entryId }))
          ?? definition.defaultEnabled,
        bindingStatus: 'recognized',
        diagnostics: stableDiagnostics(entryDiagnostics),
      });
    }));

  if (unused > 0) {
    diagnosticCodes.push('PACKAGE_RELEASE_ENTRY_UNEXPECTED');
  }
  return Object.freeze({ entries, diagnosticCodes: Object.freeze(diagnosticCodes) });
}

function unverifiedPackageEntries(
  snapshot: LocalSnapshotV1,
  recognition: InstalledPackageReleaseRecognitionV1,
): readonly LocalPreviewActualEntryV1[] {
  return Object.freeze(recognition.entries.map((claim): LocalPreviewActualEntryV1 => {
    const sourceKinds = new Set(claim.sources.map(({ kind }) => kind));
    const activations = claim.sources.map(
      (source) => localSourceActivation(snapshot, source),
    );
    const enabledValues = activations.map(({ enabled }) => enabled);
    const effectiveEnabledValues = activations.map(
      ({ effectiveEnabled }) => effectiveEnabled,
    );
    const enabled = enabledValues.length === 1 ? enabledValues[0] ?? null : null;
    const effectiveEnabled = effectiveEnabledValues.length === 1
      ? effectiveEnabledValues[0] ?? null
      : null;
    return Object.freeze({
      entryId: claim.entryId,
      kind: sourceKinds.size === 1
        ? (claim.sources[0]?.kind ?? 'unknown')
        : 'unknown',
      enabled,
      effectiveEnabled,
      defaultEnabled: null,
      bindingStatus: recognition.status === 'withdrawn'
        ? 'unverified-withdrawn'
        : 'unverified',
      diagnostics: Object.freeze([]),
    });
  }));
}

/**
 * Tavern host state names packages by bounded identifiers: the snapshot
 * schema does not apply the package ID grammar, so captures from any Scripts
 * release stay readable. An ID that names no type is shown as a MOD, the type
 * without official authority, rather than failing the capture.
 */
function hostPackageType(packageId: string): WorkshopPackageType {
  return workshopPackageTypeOf(packageId) ?? 'mod';
}

function observedRelease(
  recognition: InstalledPackageReleaseRecognitionV1,
): LocalPreviewObservedPackageReleaseV1 {
  return Object.freeze({
    version: recognition.version,
    artifactSha256: recognition.artifactSha256,
    availability: recognition.status,
  });
}

function packageStates(
  coreVersion: string | undefined,
  snapshot: LocalSnapshotV1,
  recognition: InstalledPackageRecognitionV1,
  closure: HydratedReleaseDocumentClosureV1 | null,
  defaults: ReadonlyMap<string, boolean> | undefined,
): Readonly<{
  packages: readonly LocalPreviewActualPackageV1[];
  hasMissingDocument: boolean;
}> {
  const documents = hydratedReleaseLookup(closure);
  const releasesByPackage = recognizedReleasesByPackage(recognition);

  let hasMissingDocument = false;
  const installation = snapshot.tavern?.installation;
  const recoveryRequired = snapshot.tavern?.diagnostics.some(
    ({ code }) => code === 'installation-recovery-required',
  ) ?? false;
  if (installation !== null && installation !== undefined) {
    const packages = Object.freeze(installation.packages.map(
      (installedPackage): LocalPreviewActualPackageV1 => {
        const recognized = releasesByPackage.get(installedPackage.packageId)?.find(
          (release) => matchesInstalledRelease(installedPackage, release),
        );
        const hydrated = documents.get(workshopTavernReleaseCoordinateKeyV1(
          installedPackage.packageId,
          installedPackage.version,
        ));
        const availability = recognized?.status
          ?? hydrated?.availability
          ?? 'not-in-snapshot';
        const selectedRelease = Object.freeze({
          version: installedPackage.version,
          artifactSha256: installedPackage.artifactSha256,
          availability,
        });
        const diagnosticCodes: (LocalPreviewActualDiagnosticCode | LocalPreviewActualDiagnosticV1)[] =
          recognized?.diagnostics.map(({ code }) => recognitionDiagnosticCode(code))
            ?? [];
        const ineligible = hydrated === undefined
          ? null
          : releaseIneligibility(installedPackage.packageId, installedPackage.version, hydrated, coreVersion);
        if (ineligible !== null) diagnosticCodes.push(ineligible);
        let entries: readonly LocalPreviewActualEntryV1[] = Object.freeze([]);
        if (hydrated !== undefined) {
          const verified = verifiedPackageEntries(snapshot, recognized, hydrated, recoveryRequired, defaults);
          entries = verified.entries;
          diagnosticCodes.push(...verified.diagnosticCodes);
        } else if (recognized !== undefined) {
          entries = unverifiedPackageEntries(snapshot, recognized);
          if (availability === 'available' || availability === 'yanked') {
            hasMissingDocument = true;
            diagnosticCodes.push('PACKAGE_RELEASE_DOCUMENT_MISSING');
          }
        } else if (availability === 'available' || availability === 'yanked') {
          hasMissingDocument = true;
          diagnosticCodes.push('PACKAGE_RELEASE_DOCUMENT_MISSING');
        }
        return Object.freeze({
          kind: 'package',
          id: installedPackage.packageId,
          packageType: hostPackageType(installedPackage.packageId),
          installationOwnership: installedPackage.installationOwnership,
          selectedRelease,
          observedReleases: Object.freeze([selectedRelease]),
          entries,
          diagnostics: stableDiagnostics(diagnosticCodes),
        });
      },
    ));
    return Object.freeze({ packages, hasMissingDocument });
  }
  const packages = Object.freeze([...releasesByPackage.entries()]
    .sort(([left], [right]) => compareUtf16CodeUnits(left, right))
    .map(([packageId, unsortedReleases]): LocalPreviewActualPackageV1 => {
      const releases = [...unsortedReleases].sort((left, right) => (
        compareUtf16CodeUnits(left.version, right.version)
        || compareUtf16CodeUnits(left.artifactSha256Prefix, right.artifactSha256Prefix)
      ));
      const diagnosticCodes: (LocalPreviewActualDiagnosticCode | LocalPreviewActualDiagnosticV1)[] = releases.flatMap(
        ({ diagnostics }) => diagnostics.map(({ code }) => recognitionDiagnosticCode(code)),
      );
      const selected = releases.length === 1 ? releases[0]! : null;
      let entries: readonly LocalPreviewActualEntryV1[] = Object.freeze([]);
      if (selected) {
        const document = documents.get(workshopTavernReleaseCoordinateKeyV1(packageId, selected.version));
        if (
          (selected.status === 'available' || selected.status === 'yanked')
          && document
        ) {
          const verified = verifiedPackageEntries(snapshot, selected, document);
          entries = verified.entries;
          diagnosticCodes.push(...verified.diagnosticCodes);
          const ineligible = releaseIneligibility(packageId, selected.version, document, coreVersion);
          if (ineligible !== null) diagnosticCodes.push(ineligible);
        } else {
          entries = unverifiedPackageEntries(snapshot, selected);
          if (selected.status === 'available' || selected.status === 'yanked') {
            hasMissingDocument = true;
            diagnosticCodes.push('PACKAGE_RELEASE_DOCUMENT_MISSING');
          } else if (selected.status === 'withdrawn') {
            diagnosticCodes.push('PACKAGE_RELEASE_WITHDRAWN_UNVERIFIED');
          }
        }
      }
      const observedReleases = Object.freeze(releases.map(observedRelease));
      return Object.freeze({
        kind: 'package',
        id: packageId,
        packageType: hostPackageType(packageId),
        installationOwnership: 'manual',
        selectedRelease: observedReleases.length === 1
          ? observedReleases[0]!
          : null,
        observedReleases,
        entries,
        diagnostics: stableDiagnostics(diagnosticCodes),
      });
    }));
  return Object.freeze({ packages, hasMissingDocument });
}

function closureStatus(
  closure: HydratedReleaseDocumentClosureV1 | null,
  packages: readonly LocalPreviewActualPackageV1[],
  hasMissingDocument: boolean,
): LocalPreviewActualStateV1['closureStatus'] {
  if (closure === null) return 'not-hydrated';
  if (closure.status === 'unverified-withdrawn') return 'unverified-withdrawn';
  if (
    hasMissingDocument
    || packages.some(({ selectedRelease, observedReleases }) => (
      selectedRelease === null
      || observedReleases.some(({ availability }) => (
        availability === 'not-in-snapshot'
        || availability === 'artifact-mismatch'
        || availability === 'withdrawn'
      ))
    ))
  ) {
    return 'incomplete';
  }
  return 'complete';
}

const tavernCaptureDiagnosticCode = {
  'host-incompatible': 'TAVERN_HOST_INCOMPATIBLE',
  'component-selection-invalid': 'TAVERN_COMPONENT_SELECTION_INVALID',
  'installation-drift': 'TAVERN_INSTALLATION_DRIFT',
  'component-selection-reset': 'TAVERN_COMPONENT_SELECTION_RESET',
  'installation-recovery-required': 'TAVERN_INSTALLATION_RECOVERY_REQUIRED',
  'orphan-binding-marker': 'TAVERN_ORPHAN_BINDING_MARKER',
  'ownership-ambiguous': 'TAVERN_OWNERSHIP_AMBIGUOUS',
  'primary-worldbook-unreadable': 'TAVERN_PRIMARY_WORLDBOOK_UNREADABLE',
  'resource-limit-exceeded': 'TAVERN_RESOURCE_LIMIT_EXCEEDED',
  'third-party-scripts-unreadable': 'TAVERN_THIRD_PARTY_SCRIPTS_UNREADABLE',
  'primary-worldbook-missing': 'TAVERN_PRIMARY_WORLDBOOK_MISSING',
  'script-activation-unconfirmed': 'TAVERN_SCRIPT_ACTIVATION_UNCONFIRMED',
} as const satisfies Readonly<Record<
  WorkshopTavernSnapshotNoticeCode,
  LocalPreviewActualDiagnosticCode
>>;

function isKnownTavernNotice(code: string): code is WorkshopTavernSnapshotNoticeCode {
  return Object.hasOwn(tavernCaptureDiagnosticCode, code);
}

/** Every collection's unusable items are third-party content its warning names. */
const unusableItemDiagnosticCode = {
  primaryWorldbook: 'TAVERN_THIRD_PARTY_ENTRIES_SKIPPED',
  characterRegexes: 'TAVERN_THIRD_PARTY_REGEXES_SKIPPED',
  globalRegexes: 'TAVERN_THIRD_PARTY_EXTERNAL_REGEXES_SKIPPED',
  presetRegexes: 'TAVERN_THIRD_PARTY_EXTERNAL_REGEXES_SKIPPED',
} as const satisfies Readonly<Record<
  WorkshopTavernSnapshotUnusableItemV1['scope'],
  LocalPreviewActualDiagnosticCode
>>;
const NAMED_UNUSABLE_ITEM_LIMIT = 16;

function tavernCaptureDiagnosticCodes(
  snapshot: LocalSnapshotV1,
): readonly LocalPreviewActualDiagnosticV1[] {
  const tavern = snapshot.tavern;
  const failures = snapshot.scriptIssues ?? [];
  const scriptIssues = failures.length === 0 ? [] : [diagnostic('TAVERN_THIRD_PARTY_SCRIPTS_UNREADABLE', [{
    kind: 'third-party-entries',
    entries: failures.slice(0, NAMED_UNUSABLE_ITEM_LIMIT).map(({ id, name }) => ({
      uid: null, name: name === null ? id : id === null ? name : `${name} · ${id}`,
    })),
    omittedCount: Math.max(0, failures.length - NAMED_UNUSABLE_ITEM_LIMIT),
  }])];
  if (!tavern) return Object.freeze(scriptIssues);
  // A notice from a newer writer is kept and never reads as clean.
  const notices = tavern.diagnostics.filter(({ code }) => (
    code !== 'third-party-scripts-unreadable' || failures.length === 0
  )).map(({ code, ownership, unmanagedWorldbookEntries }) => {
    if (code === 'installation-drift' && unmanagedWorldbookEntries !== undefined) {
      return diagnostic('TAVERN_UNMANAGED_WORLDBOOK_ENTRIES', [{
        kind: 'third-party-entries',
        ...unmanagedWorldbookEntries,
      }]);
    }
    return isKnownTavernNotice(code)
      ? diagnostic(
          tavernCaptureDiagnosticCode[code],
          ownership === undefined ? [] : [{ kind: 'ownership' as const, ...ownership }],
        )
      : diagnostic('TAVERN_CAPTURE_NOTICE_UNRECOGNIZED');
  });
  const unusableByCode = new Map<LocalPreviewActualDiagnosticCode, WorkshopTavernSnapshotUnusableItemV1[]>();
  for (const item of tavern.unusableItems) {
    const code = unusableItemDiagnosticCode[item.scope];
    const items = unusableByCode.get(code);
    if (items === undefined) unusableByCode.set(code, [item]);
    else items.push(item);
  }
  const unusable = [...unusableByCode].map(([code, items]) => diagnostic(code, [{
    kind: 'third-party-entries' as const,
    entries: items.slice(0, NAMED_UNUSABLE_ITEM_LIMIT).map(({ id, name }) => ({
      uid: typeof id === 'number' ? id : null,
      name,
    })),
    omittedCount: Math.max(0, items.length - NAMED_UNUSABLE_ITEM_LIMIT),
  }]));
  return Object.freeze([...notices, ...unusable, ...scriptIssues]);
}

function tavernEnvironmentDiagnostics(
  snapshot: LocalSnapshotV1,
): readonly LocalPreviewActualDiagnosticV1[] {
  const diagnostics: LocalPreviewActualDiagnosticV1[] = [];
  const regexExecution = snapshot.environment.regexExecution;
  const hasEnabledCharacterRegex = snapshot.projection.regexes.some(
    ({ enabled }) => enabled === true,
  );
  if (hasEnabledCharacterRegex && regexExecution !== null) {
    if (!regexExecution.extensionEnabled) {
      diagnostics.push(diagnostic('TAVERN_REGEX_EXTENSION_DISABLED'));
    } else if (!regexExecution.characterAllowed) {
      diagnostics.push(diagnostic('TAVERN_CHARACTER_REGEX_NOT_ALLOWED'));
    }
  }

  // Every stored character Regex that runs, an unusable one included, holds its ID.
  const characterNamesById = new Map<string, (string | null)[]>();
  const addCharacterRegex = (id: string, name: string | null) => {
    const names = characterNamesById.get(id);
    if (names === undefined) characterNamesById.set(id, [name]);
    else names.push(name);
  };
  for (const { effectiveEnabled, locator } of snapshot.projection.regexes) {
    if (effectiveEnabled !== true || locator === null) continue;
    addCharacterRegex(locator.sourceId, locator.sourceName);
  }
  for (const item of snapshot.tavern?.unusableItems ?? []) {
    if (
      item.scope !== 'characterRegexes' || item.id === null
      || resolveLocalRegexEffectiveEnabledV1(item.enabled, 'character', regexExecution) !== true
    ) continue;
    addCharacterRegex(item.id, item.name);
  }
  // Helper starts no character script while the character's switch is off.
  if (
    snapshot.environment.scriptExecution?.characterEnabled === false
    && snapshot.projection.scripts.some(({ enabled }) => enabled)
  ) {
    diagnostics.push(diagnostic('TAVERN_CHARACTER_SCRIPTS_DISABLED'));
  }

  // Every stored external item is evidence, an unusable one included.
  for (const { effectiveEnabled, scope, id, name } of snapshot.externalRegexes) {
    const characterNames = id === null ? undefined : characterNamesById.get(id);
    if (!effectiveEnabled || id === null || characterNames === undefined) continue;
    diagnostics.push(diagnostic('TAVERN_EXTERNAL_REGEX_ID_CONFLICT', [{
      kind: 'regex-conflict', id, characterNames: Object.freeze(characterNames),
      externalName: name, scope,
    }]));
  }
  return Object.freeze(diagnostics);
}

/**
 * Builds the immutable local truth used as the sole baseline for V1 proposals.
 * This function never performs candidate search or mutates imported switches.
 */
export function createLocalPreviewActualStateV1(input: Readonly<{
  snapshot: LocalSnapshotV1;
  binding: LocalCardManifestBindingV1;
  recognition: InstalledPackageRecognitionV1;
  closure: HydratedReleaseDocumentClosureV1 | null;
  /** The installed configuration's in-place replacements, when its releases are verified. */
  replacements?: LocalPreviewReplacementAnalysis | null;
  verifiedOriginals?: ReadonlyMap<string, WorkshopEntryPatchJson>;
}>): LocalPreviewActualStateV1 {
  const defaults = input.replacements?.targets.length
    ? localPreviewReplacementEffectiveDefaults(input.replacements)
    : undefined;
  const core = coreState(input.binding, input.snapshot, input.replacements ?? null, input.verifiedOriginals, defaults);
  const packageProjection = packageStates(
    core?.version,
    input.snapshot,
    input.recognition,
    input.closure,
    defaults,
  );
  const diagnostics = [
    ...input.binding.diagnostics.map(cardDiagnostic),
    ...(core?.diagnostics ?? []),
    ...packageProjection.packages.flatMap(({ diagnostics }) => diagnostics),
    ...tavernCaptureDiagnosticCodes(input.snapshot),
    ...tavernEnvironmentDiagnostics(input.snapshot),
  ];
  const result: LocalPreviewActualStateV1 = {
    coverage: input.snapshot.coverage,
    regexExecution: input.snapshot.environment.regexExecution,
    scriptExecution: input.snapshot.environment.scriptExecution,
    cardContext: input.binding.status,
    coreVersion: input.binding.coreVersion,
    cardManifestHash: input.binding.cardManifestHash,
    closureStatus: closureStatus(
      input.closure,
      packageProjection.packages,
      packageProjection.hasMissingDocument,
    ),
    core,
    packages: packageProjection.packages,
    diagnostics: stableDiagnostics(diagnostics),
  };
  return deepFreezeLocalPreviewValue(result) as LocalPreviewActualStateV1;
}
