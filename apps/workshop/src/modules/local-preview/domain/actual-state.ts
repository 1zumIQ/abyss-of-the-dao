import {
  WORKSHOP_TAVERN_SUPPORTED_SILLY_TAVERN_VERSION_RANGE,
  type WorkshopTavernRegexExecutionV1,
  type WorkshopTavernSnapshotCoverageV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import type { ManagedEntryDefinitionV1 } from '@daoyuan/catalog-data/workshop-card-manifests';
import semver from 'semver';

import type { ReleaseDocumentEntryV1 } from '@/modules/registry/domain';

import type {
  LocalCardManifestBindingDiagnostic,
  LocalCardManifestLocatorEvidenceV1,
  LocalCardManifestBindingV1,
  LocalManagedEntryBindingStatus,
  LocalRegexImplementationGroupBindingV1,
} from './card-manifest-binding';
import {
  isWorkshopTavernLedgerPackageInventoryExactV1,
  isWorkshopTavernRecognizedInventoryCoveredByLedgerV1,
  type InstalledPackageRecognitionV1,
  type InstalledPackageReleaseRecognitionDiagnosticCode,
  type InstalledPackageReleaseRecognitionStatus,
  type InstalledPackageReleaseRecognitionV1,
} from './installed-package-recognition';
import {
  resolveLocalRegexEffectiveEnabledV1,
  type LocalSnapshotV1,
} from './local-snapshot';
import type {
  HydratedReleaseDocumentClosureV1,
  HydratedReleaseDocumentV1,
} from './release-document-closure';

export const localPreviewActualDiagnosticCodes = [
  'CARD_MANIFEST_NAME_MISMATCH',
  'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED',
  'CARD_MANIFEST_ENTRY_TAVERN_OBSERVABLE_HASH_MISSING',
  'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS',
  'CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED',
  'CARD_MANIFEST_ENTRY_ENABLED_INVALID',
  'CARD_COMPONENT_SELECTION_INVALID',
  'CARD_COMPONENT_SELECTED_UNAVAILABLE',
  'CARD_COMPONENT_SELECTION_RESET',
  'PACKAGE_RELEASE_NOT_IN_SNAPSHOT',
  'PACKAGE_RELEASE_ARTIFACT_MISMATCH',
  'PACKAGE_RELEASE_PACKAGE_CONTRADICTION',
  'PACKAGE_RELEASE_ENTRY_CONTRADICTION',
  'PACKAGE_RELEASE_ENTRY_DUPLICATE',
  'PACKAGE_RELEASE_ENTRY_SOURCE_CONTRADICTION',
  'PACKAGE_RELEASE_DOCUMENT_MISSING',
  'PACKAGE_RELEASE_ENTRY_MISSING',
  'PACKAGE_RELEASE_ENTRY_UNEXPECTED',
  'PACKAGE_RELEASE_ENTRY_KIND_MISMATCH',
  'PACKAGE_RELEASE_ENTRY_ENABLED_INVALID',
  'PACKAGE_RELEASE_WITHDRAWN_UNVERIFIED',
  'TAVERN_HOST_INCOMPATIBLE',
  'TAVERN_COMPONENT_SELECTION_INVALID',
  'TAVERN_INSTALLATION_DRIFT',
  'TAVERN_INSTALLATION_RECOVERY_REQUIRED',
  'TAVERN_ORPHAN_BINDING_MARKER',
  'TAVERN_OWNERSHIP_AMBIGUOUS',
  'TAVERN_PRIMARY_WORLDBOOK_UNREADABLE',
  'TAVERN_RESOURCE_LIMIT_EXCEEDED',
  'TAVERN_EXTENSION_MISSING',
  'TAVERN_EXTENSION_DISABLED',
  'TAVERN_EXTENSION_VERSION_UNSUPPORTED',
  'TAVERN_RUNTIME_VERSION_UNVERIFIED',
  'TAVERN_RUNTIME_VERSION_UNSUPPORTED',
  'TAVERN_REGEX_EXTENSION_DISABLED',
  'TAVERN_CHARACTER_REGEX_NOT_ALLOWED',
  'TAVERN_EXTERNAL_REGEX_ID_CONFLICT',
] as const;

export type LocalPreviewActualDiagnosticCode =
  typeof localPreviewActualDiagnosticCodes[number];

export type LocalPreviewActualDiagnosticEffect =
  | 'warning'
  | 'blocking'
  | 'no-verdict';

/** Safe local evidence; bodies, hashes, and raw snapshots never enter diagnostics. */
export type LocalPreviewDiagnosticSubjectV1 =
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
    characterNames: readonly string[];
    externalName: string;
    scope: 'global' | 'preset';
  }>
  | Readonly<{ kind: 'runtime'; version: string; versionRange: string }>;

export type LocalPreviewActualDiagnosticV1 = Readonly<{
  code: LocalPreviewActualDiagnosticCode;
  effect: LocalPreviewActualDiagnosticEffect;
  subjects?: readonly LocalPreviewDiagnosticSubjectV1[];
}>;

export type LocalPreviewManagedEntryKindV1 =
  | ManagedEntryDefinitionV1['kind']
  | 'unknown';

export type LocalPreviewActualEntryV1 = Readonly<{
  entryId: string;
  kind: LocalPreviewManagedEntryKindV1;
  enabled: boolean | null;
  effectiveEnabled: boolean | null;
  defaultEnabled: boolean | null;
  bindingStatus:
    | LocalManagedEntryBindingStatus
    | 'recognized'
    | 'unverified-withdrawn'
    | 'unverified';
  implementationPeerEntryId?: string | null;
  diagnostics: readonly LocalPreviewActualDiagnosticV1[];
}>;

export type LocalPreviewComponentImplementationV1 = Readonly<{
  sourceComponentId: string;
  generatedComponentId: string;
  role: 'source' | 'generated';
  observation: LocalRegexImplementationGroupBindingV1['observation'];
}>;

export type LocalPreviewAvailableEntryV1 = Readonly<{
  entryId: string;
  kind: ManagedEntryDefinitionV1['kind'];
  enabled: boolean | null;
  effectiveEnabled: boolean | null;
  defaultEnabled: boolean;
  bindingStatus: LocalPreviewActualEntryV1['bindingStatus'];
  implementationPeerEntryId?: string | null;
  diagnostics: readonly LocalPreviewActualDiagnosticV1[];
}>;

/**
 * One CardManifest installation candidate. Availability is catalog state, not
 * evidence that the component is currently materialized in Tavern.
 */
export type LocalPreviewAvailableComponentV1 = Readonly<{
  kind: 'component';
  id: string;
  version: string;
  required: boolean;
  addressable: boolean;
  implementation?: LocalPreviewComponentImplementationV1 | null;
  entries: readonly LocalPreviewAvailableEntryV1[];
}>;

export type LocalPreviewActualComponentV1 = Readonly<{
  kind: 'component';
  id: string;
  version: string;
  required: boolean;
  implementation?: LocalPreviewComponentImplementationV1 | null;
  entries: readonly LocalPreviewActualEntryV1[];
  diagnostics: readonly LocalPreviewActualDiagnosticV1[];
}>;

export type LocalPreviewObservedPackageReleaseV1 = Readonly<{
  version: string;
  artifactSha256: string | null;
  availability: InstalledPackageReleaseRecognitionStatus;
}>;

export type LocalPreviewActualPackageV1 = Readonly<{
  kind: 'package';
  id: string;
  packageType: 'dlc' | 'mod';
  installationOwnership: 'manual' | 'automatic';
  /** Null when one package has contradictory release observations. */
  selectedRelease: LocalPreviewObservedPackageReleaseV1 | null;
  observedReleases: readonly LocalPreviewObservedPackageReleaseV1[];
  entries: readonly LocalPreviewActualEntryV1[];
  diagnostics: readonly LocalPreviewActualDiagnosticV1[];
}>;

export type LocalPreviewActualStateV1 = Readonly<{
  coverage: WorkshopTavernSnapshotCoverageV1;
  /** Captured host execution gates; null for ordinary imported card files. */
  regexExecution: WorkshopTavernRegexExecutionV1 | null;
  cardContext: 'exact' | 'unsupported-card';
  coreVersion: string | null;
  cardManifestHash: string | null;
  closureStatus:
    | 'complete'
    | 'not-hydrated'
    | 'incomplete'
    | 'unverified-withdrawn';
  availableComponents: readonly LocalPreviewAvailableComponentV1[];
  components: readonly LocalPreviewActualComponentV1[];
  packages: readonly LocalPreviewActualPackageV1[];
  diagnostics: readonly LocalPreviewActualDiagnosticV1[];
}>;

export const localPreviewActualDiagnosticEffectsV1 = {
  CARD_MANIFEST_NAME_MISMATCH: 'no-verdict',
  CARD_MANIFEST_ENTRY_CONTENT_MODIFIED: 'warning',
  CARD_MANIFEST_ENTRY_TAVERN_OBSERVABLE_HASH_MISSING: 'warning',
  CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS: 'blocking',
  CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED: 'warning',
  CARD_MANIFEST_ENTRY_ENABLED_INVALID: 'warning',
  CARD_COMPONENT_SELECTION_INVALID: 'blocking',
  CARD_COMPONENT_SELECTED_UNAVAILABLE: 'blocking',
  CARD_COMPONENT_SELECTION_RESET: 'warning',
  PACKAGE_RELEASE_NOT_IN_SNAPSHOT: 'no-verdict',
  PACKAGE_RELEASE_ARTIFACT_MISMATCH: 'blocking',
  PACKAGE_RELEASE_PACKAGE_CONTRADICTION: 'blocking',
  PACKAGE_RELEASE_ENTRY_CONTRADICTION: 'blocking',
  PACKAGE_RELEASE_ENTRY_DUPLICATE: 'blocking',
  PACKAGE_RELEASE_ENTRY_SOURCE_CONTRADICTION: 'blocking',
  PACKAGE_RELEASE_DOCUMENT_MISSING: 'no-verdict',
  PACKAGE_RELEASE_ENTRY_MISSING: 'blocking',
  PACKAGE_RELEASE_ENTRY_UNEXPECTED: 'blocking',
  PACKAGE_RELEASE_ENTRY_KIND_MISMATCH: 'blocking',
  PACKAGE_RELEASE_ENTRY_ENABLED_INVALID: 'blocking',
  PACKAGE_RELEASE_WITHDRAWN_UNVERIFIED: 'no-verdict',
  TAVERN_HOST_INCOMPATIBLE: 'blocking',
  TAVERN_COMPONENT_SELECTION_INVALID: 'blocking',
  TAVERN_INSTALLATION_DRIFT: 'blocking',
  TAVERN_INSTALLATION_RECOVERY_REQUIRED: 'warning',
  TAVERN_ORPHAN_BINDING_MARKER: 'warning',
  TAVERN_OWNERSHIP_AMBIGUOUS: 'blocking',
  TAVERN_PRIMARY_WORLDBOOK_UNREADABLE: 'blocking',
  TAVERN_RESOURCE_LIMIT_EXCEEDED: 'blocking',
  TAVERN_EXTENSION_MISSING: 'blocking',
  TAVERN_EXTENSION_DISABLED: 'blocking',
  TAVERN_EXTENSION_VERSION_UNSUPPORTED: 'blocking',
  TAVERN_RUNTIME_VERSION_UNVERIFIED: 'blocking',
  TAVERN_RUNTIME_VERSION_UNSUPPORTED: 'blocking',
  TAVERN_REGEX_EXTENSION_DISABLED: 'warning',
  TAVERN_CHARACTER_REGEX_NOT_ALLOWED: 'warning',
  TAVERN_EXTERNAL_REGEX_ID_CONFLICT: 'warning',
} as const satisfies Readonly<Record<
  LocalPreviewActualDiagnosticCode,
  LocalPreviewActualDiagnosticEffect
>>;

const actualDiagnosticOrder = new Map(
  localPreviewActualDiagnosticCodes.map((code, index) => [code, index] as const),
);

function compareBinaryText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

/** Deep-freezes JSON-like local preview projections without retaining raw input. */
export function deepFreezeLocalPreviewValue<Value>(value: Value): Readonly<Value> {
  if (typeof value !== 'object' || value === null) return value;
  const pending: object[] = [value];
  const visited = new WeakSet<object>();
  while (pending.length > 0) {
    const current = pending.pop();
    if (current === undefined || visited.has(current)) continue;
    visited.add(current);
    for (const nested of Object.values(
      current as Readonly<Record<string, unknown>>,
    )) {
      if (
        typeof nested === 'object'
        && nested !== null
        && !ArrayBuffer.isView(nested)
      ) {
        pending.push(nested);
      }
    }
    Object.freeze(current);
  }
  return value;
}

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
        // One binding owns each entry; component and global views reuse its evidence.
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
  return kind === 'regex'
    ? resolveLocalRegexEffectiveEnabledV1(
        enabled,
        'character',
        snapshot.environment.regexExecution,
      )
    : enabled;
}

export type LocalPreviewRuntimeStatusV1 =
  | 'enabled'
  | 'mixed'
  | 'disabled'
  | 'unknown';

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

function componentCatalogAndStates(
  binding: LocalCardManifestBindingV1,
  snapshot: LocalSnapshotV1,
): Readonly<{
  availableComponents: readonly LocalPreviewAvailableComponentV1[];
  components: readonly LocalPreviewActualComponentV1[];
  diagnostics: readonly LocalPreviewActualDiagnosticV1[];
}> {
  if (binding.status !== 'exact') {
    return Object.freeze({
      availableComponents: Object.freeze([]),
      components: Object.freeze([]),
      diagnostics: Object.freeze([]),
    });
  }
  const definitions = new Map(binding.manifest.entries.map((entry) => (
    [entry.entryId, entry] as const
  )));
  const bindings = new Map(binding.entries.map((entry) => (
    [entry.entryId, entry] as const
  )));
  const implementationByComponentId = new Map<string, Readonly<{
    group: LocalRegexImplementationGroupBindingV1;
    role: 'source' | 'generated';
  }>>();
  const implementationPeers = new Map<string, string>();
  for (const group of binding.regexImplementationGroups ?? []) {
    implementationByComponentId.set(group.sourceComponentId, {
      group,
      role: 'source',
    });
    implementationByComponentId.set(group.generatedComponentId, {
      group,
      role: 'generated',
    });
    for (const member of group.members) {
      implementationPeers.set(member.sourceEntryId, member.generatedEntryId);
      implementationPeers.set(member.generatedEntryId, member.sourceEntryId);
    }
  }

  const availableComponents = [...binding.manifest.components]
    .sort((left, right) => compareBinaryText(left.id, right.id))
    .map((component): LocalPreviewAvailableComponentV1 => {
      const implementationProjection = implementationByComponentId.get(component.id);
      const implementation: LocalPreviewComponentImplementationV1 | null =
        implementationProjection === undefined
          ? null
          : Object.freeze({
              sourceComponentId: implementationProjection.group.sourceComponentId,
              generatedComponentId: implementationProjection.group.generatedComponentId,
              role: implementationProjection.role,
              observation: implementationProjection.group.observation,
            });
      const entries = Object.freeze([...component.memberEntryIds]
        .sort(compareBinaryText)
        .map((entryId): LocalPreviewAvailableEntryV1 => {
          const definition = definitions.get(entryId);
          if (!definition) {
            throw new TypeError('CardManifest component references an unknown entry');
          }
          const localBinding = bindings.get(entryId);
          const entryDiagnostics = stableDiagnostics(
            localBinding?.diagnostics.map(cardDiagnostic)
              ?? ['CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED'],
          );
          return Object.freeze({
            entryId,
            kind: definition.kind,
            enabled: localBinding?.enabled ?? null,
            effectiveEnabled: effectiveEntryEnabled(
              snapshot,
              definition.kind,
              localBinding?.enabled ?? null,
            ),
            defaultEnabled: definition.defaultEnabled,
            bindingStatus: localBinding?.status ?? 'unmatched',
            implementationPeerEntryId: implementationPeers.get(entryId) ?? null,
            diagnostics: entryDiagnostics,
          });
        }));
      const addressable = implementationProjection === undefined
        ? entries.length === 0
          ? component.required
          : entries.every(({ enabled, entryId }) => (
              typeof enabled === 'boolean'
              && bindings.get(entryId)?.sourceIndex !== null
            ))
        : implementationProjection.group.observation.kind !== 'unavailable';
      return Object.freeze({
        kind: 'component',
        id: component.id,
        version: binding.coreVersion,
        required: component.required,
        addressable,
        implementation,
        entries,
      });
    });

  const implementationComponentIds = new Set(
    [...implementationByComponentId.keys()],
  );
  const ordinaryCandidates = availableComponents.filter(
    ({ id }) => !implementationComponentIds.has(id),
  );
  const componentSelection = snapshot.tavern?.componentSelection ?? null;
  const selectionIsCurrent = componentSelection !== null
    && componentSelection.coreVersion === binding.coreVersion
    && componentSelection.cardManifestHash === binding.cardManifestHash;
  const selectedOptionalIds = new Set<string>();
  const selectionDiagnosticCodes: LocalPreviewActualDiagnosticCode[] = [];
  if (componentSelection === null) {
    for (const candidate of ordinaryCandidates) {
      if (
        !candidate.required
        && candidate.addressable
        && candidate.entries.some(({ enabled }) => enabled === true)
      ) {
        selectedOptionalIds.add(candidate.id);
      }
    }
  } else if (selectionIsCurrent) {
    const optionalById = new Map(ordinaryCandidates
      .filter(({ required }) => !required)
      .map((candidate) => [candidate.id, candidate] as const));
    for (const componentId of componentSelection.selectedComponentIds) {
      if (!optionalById.has(componentId)) {
        selectionDiagnosticCodes.push('CARD_COMPONENT_SELECTION_INVALID');
        continue;
      }
      selectedOptionalIds.add(componentId);
    }
  } else {
    // A component selection belongs to one exact CardManifest. Once either
    // identity changes, old optional membership has no authority in the new
    // graph: start from required components and let the current resolver
    // select only what the new package closure requires.
    selectionDiagnosticCodes.push('CARD_COMPONENT_SELECTION_RESET');
  }

  const components = availableComponents.flatMap(
    (candidate): readonly LocalPreviewActualComponentV1[] => {
      const implementationProjection = implementationByComponentId.get(candidate.id);
      const selectedComponentId = implementationProjection === undefined
        || implementationProjection.group.observation.kind === 'unavailable'
        ? null
        : implementationProjection.group.observation.componentId;
      const selected = implementationProjection === undefined
        ? candidate.required || selectedOptionalIds.has(candidate.id)
        : selectedComponentId === candidate.id;
      if (!selected) return [];
      const entries = Object.freeze(candidate.entries.map(
        (entry): LocalPreviewActualEntryV1 => Object.freeze({ ...entry }),
      ));
      const diagnostics = stableDiagnostics([
        ...entries.flatMap(({ diagnostics }) => diagnostics),
        ...(
          implementationProjection === undefined && !candidate.addressable
            ? ['CARD_COMPONENT_SELECTED_UNAVAILABLE' as const]
            : []
        ),
      ]);
      return [Object.freeze({
        kind: 'component',
        id: candidate.id,
        version: candidate.version,
        required: candidate.required,
        implementation: candidate.implementation ?? null,
        entries,
        diagnostics,
      })];
    },
  );
  return Object.freeze({
    availableComponents: Object.freeze(availableComponents),
    components: Object.freeze(components),
    diagnostics: stableDiagnostics(selectionDiagnosticCodes),
  });
}

function createReleaseKey(packageId: string, version: string): string {
  return `${packageId}\u0000${version}`;
}

function hydratedDocumentLookup(
  closure: HydratedReleaseDocumentClosureV1 | null,
): ReadonlyMap<string, HydratedReleaseDocumentV1> {
  return new Map((closure?.releases ?? []).map((release) => (
    [createReleaseKey(release.packageId, release.version), release] as const
  )));
}

function hasWithdrawnSourceInventoryDrift(
  snapshot: LocalSnapshotV1,
  recognition: InstalledPackageRecognitionV1,
  closure: HydratedReleaseDocumentClosureV1 | null,
): boolean {
  const installedPackages = snapshot.tavern?.installation?.packages ?? [];
  const withdrawn = closure?.withdrawn ?? [];
  return withdrawn.length > 0 && (
    !isWorkshopTavernRecognizedInventoryCoveredByLedgerV1(
      snapshot,
      recognition,
    )
    || withdrawn.some(({ packageId, version }) => {
      const installed = installedPackages.filter((pkg) => (
        pkg.packageId === packageId && pkg.version === version
      ));
      return installed.length !== 1
        || !isWorkshopTavernLedgerPackageInventoryExactV1(
          snapshot,
          installed[0]!,
          recognition,
        );
    })
  );
}

function localSourceActivation(
  snapshot: LocalSnapshotV1,
  source: Readonly<{ kind: 'worldbook' | 'regex'; sourceIndex: number }>,
): Readonly<{
  enabled: boolean | null;
  effectiveEnabled: boolean | null;
}> {
  const projections = source.kind === 'worldbook'
    ? snapshot.projection.worldbooks
    : snapshot.projection.regexes;
  const projection = projections.find(
    ({ sourceIndex }) => sourceIndex === source.sourceIndex,
  );
  const enabled = projection?.enabled ?? null;
  return Object.freeze({
    enabled,
    effectiveEnabled: source.kind === 'regex'
      ? resolveLocalRegexEffectiveEnabledV1(
          enabled,
          'character',
          snapshot.environment.regexExecution,
        )
      : enabled,
  });
}

function expectedMarkerKind(
  kind: ReleaseDocumentEntryV1['type'],
): 'worldbook' | 'regex' {
  return kind === 'regex' ? 'regex' : 'worldbook';
}

function verifiedPackageEntries(
  snapshot: LocalSnapshotV1,
  recognition: InstalledPackageReleaseRecognitionV1,
  hydrated: HydratedReleaseDocumentV1,
  recoverableMissing = false,
): Readonly<{
  entries: readonly LocalPreviewActualEntryV1[];
  diagnosticCodes: readonly LocalPreviewActualDiagnosticCode[];
}> {
  const claims = new Map(recognition.entries.map((entry) => (
    [entry.entryId, entry] as const
  )));
  const diagnosticCodes: LocalPreviewActualDiagnosticCode[] = [];
  const entries = Object.freeze(Object.entries(hydrated.document.entries)
    .sort(([left], [right]) => compareBinaryText(left, right))
    .map(([entryId, definition]): LocalPreviewActualEntryV1 => {
      const claim = claims.get(entryId);
      claims.delete(entryId);
      const entryDiagnostics: LocalPreviewActualDiagnosticCode[] = [];
      let enabled: boolean | null = null;
      let effectiveEnabled: boolean | null = null;
      if (!claim) {
        if (!recoverableMissing) {
          entryDiagnostics.push('PACKAGE_RELEASE_ENTRY_MISSING');
        }
      } else if (
        claim.sources.length !== 1
        || claim.sources[0]?.kind !== expectedMarkerKind(definition.type)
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
        defaultEnabled: definition.defaultEnabled,
        bindingStatus: 'recognized',
        implementationPeerEntryId: null,
        diagnostics: stableDiagnostics(entryDiagnostics),
      });
    }));

  if (claims.size > 0) {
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
      implementationPeerEntryId: null,
      diagnostics: Object.freeze([]),
    });
  }));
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
  snapshot: LocalSnapshotV1,
  recognition: InstalledPackageRecognitionV1,
  closure: HydratedReleaseDocumentClosureV1 | null,
): Readonly<{
  packages: readonly LocalPreviewActualPackageV1[];
  hasMissingDocument: boolean;
}> {
  const documents = hydratedDocumentLookup(closure);
  const releasesByPackage = new Map<string, InstalledPackageReleaseRecognitionV1[]>();
  for (const release of recognition.releases) {
    const releases = releasesByPackage.get(release.packageId) ?? [];
    releases.push(release);
    releasesByPackage.set(release.packageId, releases);
  }

  let hasMissingDocument = false;
  const installation = snapshot.tavern?.installation;
  const recoveryRequired = snapshot.tavern?.diagnostics.some(
    ({ code }) => code === 'installation-recovery-required',
  ) ?? false;
  if (installation !== null && installation !== undefined) {
    const packages = Object.freeze(installation.packages.map(
      (installedPackage): LocalPreviewActualPackageV1 => {
        const physical = releasesByPackage.get(installedPackage.packageId) ?? [];
        const recognized = physical.find((release) => (
          release.version === installedPackage.version
          && installedPackage.artifactSha256.startsWith(
            release.artifactSha256Prefix,
          )
          && (
            release.artifactSha256 === null
            || release.artifactSha256 === installedPackage.artifactSha256
          )
        ));
        const hydrated = documents.get(createReleaseKey(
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
        const diagnosticCodes: LocalPreviewActualDiagnosticCode[] =
          recognized?.diagnostics.map(({ code }) => recognitionDiagnosticCode(code))
            ?? [];
        let entries: readonly LocalPreviewActualEntryV1[] = Object.freeze([]);
        if (hydrated !== undefined) {
          const verificationRecognition: InstalledPackageReleaseRecognitionV1 =
            recognized ?? (hydrated.availability === 'available'
              ? Object.freeze({
                  packageId: installedPackage.packageId,
                  version: installedPackage.version,
                  artifactSha256Prefix:
                    installedPackage.artifactSha256.slice(0, 16),
                  status: 'available' as const,
                  artifactSha256: installedPackage.artifactSha256,
                  analysisMode: 'full' as const,
                  entryVerification: 'release-document-required' as const,
                  entries: Object.freeze([]),
                  diagnostics: Object.freeze([]),
                })
              : Object.freeze({
                  packageId: installedPackage.packageId,
                  version: installedPackage.version,
                  artifactSha256Prefix:
                    installedPackage.artifactSha256.slice(0, 16),
                  status: 'yanked' as const,
                  artifactSha256: installedPackage.artifactSha256,
                  analysisMode: 'history-diagnostic-only' as const,
                  entryVerification: 'release-document-required' as const,
                  entries: Object.freeze([]),
                  diagnostics: Object.freeze([]),
                }));
          const verified = verifiedPackageEntries(
            snapshot,
            verificationRecognition,
            hydrated,
            recoveryRequired,
          );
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
          packageType: installedPackage.packageId.startsWith('dlc:')
            ? 'dlc'
            : 'mod',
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
    .sort(([left], [right]) => compareBinaryText(left, right))
    .map(([packageId, unsortedReleases]): LocalPreviewActualPackageV1 => {
      const releases = [...unsortedReleases].sort((left, right) => (
        compareBinaryText(left.version, right.version)
        || compareBinaryText(left.artifactSha256Prefix, right.artifactSha256Prefix)
      ));
      const diagnosticCodes: LocalPreviewActualDiagnosticCode[] = releases.flatMap(
        ({ diagnostics }) => diagnostics.map(({ code }) => recognitionDiagnosticCode(code)),
      );
      const selected = releases.length === 1 ? releases[0]! : null;
      let entries: readonly LocalPreviewActualEntryV1[] = Object.freeze([]);
      if (selected) {
        const document = documents.get(createReleaseKey(packageId, selected.version));
        if (
          (selected.status === 'available' || selected.status === 'yanked')
          && document
        ) {
          const verified = verifiedPackageEntries(snapshot, selected, document);
          entries = verified.entries;
          diagnosticCodes.push(...verified.diagnosticCodes);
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
        packageType: packageId.startsWith('dlc:') ? 'dlc' : 'mod',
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
  'installation-recovery-required': 'TAVERN_INSTALLATION_RECOVERY_REQUIRED',
  'orphan-binding-marker': 'TAVERN_ORPHAN_BINDING_MARKER',
  'ownership-ambiguous': 'TAVERN_OWNERSHIP_AMBIGUOUS',
  'primary-worldbook-unreadable': 'TAVERN_PRIMARY_WORLDBOOK_UNREADABLE',
  'resource-limit-exceeded': 'TAVERN_RESOURCE_LIMIT_EXCEEDED',
} as const satisfies Readonly<Record<
  NonNullable<LocalSnapshotV1['tavern']>['diagnostics'][number]['code'],
  LocalPreviewActualDiagnosticCode
>>;

function tavernCaptureDiagnosticCodes(
  snapshot: LocalSnapshotV1,
): readonly LocalPreviewActualDiagnosticCode[] {
  return Object.freeze((snapshot.tavern?.diagnostics ?? []).map(
    ({ code }) => tavernCaptureDiagnosticCode[code],
  ));
}

function tavernEnvironmentDiagnostics(
  snapshot: LocalSnapshotV1,
): readonly LocalPreviewActualDiagnosticV1[] {
  const diagnostics: LocalPreviewActualDiagnosticV1[] = [];
  if (snapshot.format === 'workshop-tavern-snapshot') {
    const sillyTavernVersion = snapshot.environment.runtime?.sillyTavernVersion;
    if (
      !snapshot.coverage.runtime
      || sillyTavernVersion === undefined
      || semver.valid(sillyTavernVersion) === null
    ) {
      diagnostics.push(diagnostic('TAVERN_RUNTIME_VERSION_UNVERIFIED'));
    } else if (!semver.satisfies(
      sillyTavernVersion,
      WORKSHOP_TAVERN_SUPPORTED_SILLY_TAVERN_VERSION_RANGE,
    )) {
      diagnostics.push(diagnostic('TAVERN_RUNTIME_VERSION_UNSUPPORTED', [{
        kind: 'runtime',
        version: sillyTavernVersion,
        versionRange: WORKSHOP_TAVERN_SUPPORTED_SILLY_TAVERN_VERSION_RANGE,
      }]));
    }
  }

  if (snapshot.coverage.extensions) {
    for (const extension of snapshot.environment.extensions) {
      const subject: LocalPreviewDiagnosticSubjectV1 = Object.freeze({
        kind: 'extension', id: extension.id,
        version: extension.installed ? extension.version : null,
        versionRange: extension.versionRange,
      });
      if (!extension.installed) {
        diagnostics.push(diagnostic('TAVERN_EXTENSION_MISSING', [subject]));
        continue;
      }
      if (!extension.enabled) diagnostics.push(diagnostic('TAVERN_EXTENSION_DISABLED', [subject]));
      if (
        semver.valid(extension.version) === null
        || !semver.satisfies(extension.version, extension.versionRange)
      ) {
        diagnostics.push(diagnostic('TAVERN_EXTENSION_VERSION_UNSUPPORTED', [subject]));
      }
    }
  }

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

  const characterNamesById = new Map<string, string[]>();
  for (const { effectiveEnabled, locator } of snapshot.projection.regexes) {
    if (effectiveEnabled !== true || locator === null) continue;
    const names = characterNamesById.get(locator.sourceId) ?? [];
    names.push(locator.sourceName);
    characterNamesById.set(locator.sourceId, names);
  }
  for (const { effectiveEnabled, scope, regex } of snapshot.externalRegexes) {
    const characterNames = characterNamesById.get(regex.id);
    if (
      !effectiveEnabled || characterNames === undefined
      || !(scope === 'global' ? snapshot.coverage.globalRegexes : snapshot.coverage.presetRegexes)
    ) continue;
    diagnostics.push(diagnostic('TAVERN_EXTERNAL_REGEX_ID_CONFLICT', [{
      kind: 'regex-conflict', id: regex.id, characterNames: Object.freeze(characterNames),
      externalName: regex.scriptName, scope,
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
}>): LocalPreviewActualStateV1 {
  const componentProjection = componentCatalogAndStates(
    input.binding,
    input.snapshot,
  );
  const packageProjection = packageStates(
    input.snapshot,
    input.recognition,
    input.closure,
  );
  const diagnostics = [
    ...input.binding.diagnostics.map(cardDiagnostic),
    ...componentProjection.components.flatMap(({ diagnostics }) => diagnostics),
    ...componentProjection.diagnostics,
    ...input.binding.entries.flatMap(({ diagnostics }) => diagnostics.map(cardDiagnostic)),
    ...packageProjection.packages.flatMap(({ diagnostics }) => diagnostics),
    ...(hasWithdrawnSourceInventoryDrift(
      input.snapshot,
      input.recognition,
      input.closure,
    ) ? ['TAVERN_INSTALLATION_DRIFT' as const] : []),
    ...tavernCaptureDiagnosticCodes(input.snapshot),
    ...tavernEnvironmentDiagnostics(input.snapshot),
  ];
  const result: LocalPreviewActualStateV1 = {
    coverage: input.snapshot.coverage,
    regexExecution: input.snapshot.environment.regexExecution,
    cardContext: input.binding.status,
    coreVersion: input.binding.coreVersion,
    cardManifestHash: input.binding.cardManifestHash,
    closureStatus: closureStatus(
      input.closure,
      packageProjection.packages,
      packageProjection.hasMissingDocument,
    ),
    availableComponents: componentProjection.availableComponents,
    components: componentProjection.components,
    packages: packageProjection.packages,
    diagnostics: stableDiagnostics(diagnostics),
  };
  return deepFreezeLocalPreviewValue(result) as LocalPreviewActualStateV1;
}
