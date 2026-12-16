import {
  localPreviewVerdictDiagnosticEffectV1,
  type LocalPreviewNoVerdictReason,
  type LocalPreviewVerdictDiagnosticCode,
  type LocalPreviewVerdictResultV1,
} from '@daoyuan/previewer/domain/verdict';
import type { LocalPreviewActualDiagnosticV1 } from '@daoyuan/previewer/domain/actual-state';

import {
  locatorDiagnosticTitleVariant,
  presentLocalPreviewDiagnosticSubjects,
  type LocalPreviewDiagnosticDetailV1,
  type LocalPreviewLocatorTitleVariantV1,
} from './diagnostic-subjects';

export type {
  LocalPreviewDiagnosticDetailV1,
  LocalPreviewLocatorTitleVariantV1,
} from './diagnostic-subjects';
import type { LocalPreviewResolutionExplanationV1 } from './resolution-explanations';
import {
  compareViewModelText,
  freezeLocalPreviewViewModel,
  uniqueSortedViewModelText,
} from './shared';

export type LocalPreviewDiagnosticEvidenceV1 = Readonly<{
  diagnosticCodes: readonly LocalPreviewVerdictDiagnosticCode[];
  nodeIds: readonly string[];
  edgeIds: readonly string[];
  unresolvedRelationIds?: readonly string[];
  explanations: readonly LocalPreviewResolutionExplanationV1[];
}>;

export type LocalPreviewDiagnosticOverlayItemV1 = Readonly<{
  code: LocalPreviewVerdictDiagnosticCode;
  severity: 'warning' | 'blocked';
  /** Narrows the locator title; the UI translates every diagnostic from its code. */
  titleVariant?: LocalPreviewLocatorTitleVariantV1;
  nodeIds: readonly string[];
  edgeIds: readonly string[];
  unresolvedRelationIds: readonly string[];
  explanations: readonly LocalPreviewResolutionExplanationV1[];
  details?: readonly LocalPreviewDiagnosticDetailV1[];
  omittedDetailCount?: number;
}>;

export type LocalPreviewDiagnosticOverlayViewModelV1 = Readonly<{
  state:
    | 'clear'
    | 'checking'
    | 'no-verdict'
    | 'warning'
    | 'blocked'
    | 'conflict';
  ariaLive: 'polite';
  items: readonly LocalPreviewDiagnosticOverlayItemV1[];
  minimumConflict: Readonly<{
    explicit: boolean;
    nodeIds: readonly string[];
    edgeIds: readonly string[];
    unresolvedRelationIds: readonly string[];
  }> | null;
  highlightedNodeIds: readonly string[];
  highlightedEdgeIds: readonly string[];
  highlightedUnresolvedRelationIds: readonly string[];
}>;

/**
 * Minimal graph read model consumed by diagnostics. Keeping this structural
 * port here prevents the overlay and full graph projector from depending on
 * each other's implementation modules.
 */
type LocalPreviewDiagnosticGraphV1 = Readonly<{
  nodes: readonly Readonly<{
    nodeId: string;
    diagnosticCodes: readonly LocalPreviewVerdictDiagnosticCode[];
    membership: Readonly<{
      proposed: boolean;
    }>;
    availability: Readonly<{
      proposed: string | null;
    }>;
  }>[];
  edges: readonly Readonly<{
    edgeId: string;
    kind: 'dependency' | 'conflict';
    sourceNodeId: string;
    targetNodeId: string;
    attention: 'none' | 'warning' | 'blocked' | 'conflict';
    declarations: Readonly<{
      proposed: readonly unknown[];
    }>;
    satisfaction: Readonly<{
      proposed: 'absent' | 'satisfied' | 'unsatisfied'
        | 'conflicting' | 'unverified';
    }>;
  }>[];
  unresolvedRelations: readonly Readonly<{
    relationId: string;
    kind: 'dependency' | 'conflict';
    declaredByNodeId: string;
    attention: 'none' | 'warning' | 'blocked' | 'conflict';
    ranges: Readonly<{
      proposed: string | null;
    }>;
  }>[];
}>;

type LocalPreviewDiagnosticOverlayInputV1 = Readonly<{
  graph: LocalPreviewDiagnosticGraphV1;
  verdict: LocalPreviewVerdictResultV1;
  actualDiagnostics?: readonly LocalPreviewActualDiagnosticV1[];
  diagnosticEvidence?: LocalPreviewDiagnosticEvidenceV1 | null;
  minimumConflict?: LocalPreviewDiagnosticEvidenceV1 | null;
  /** Owner-supplied evidence for check findings that have no actual subject. */
  checkDetails?: Readonly<Partial<Record<
    LocalPreviewVerdictDiagnosticCode,
    readonly LocalPreviewDiagnosticDetailV1[]
  >>>;
}>;

type LocalPreviewDiagnosticCategoryV1 =
  | 'content'
  | 'matching'
  | 'relation'
  | 'environment'
  | 'coverage';

export const localPreviewDiagnosticCategoriesV1 = {
  CARD_MANIFEST_NAME_MISMATCH: 'matching',
  CARD_MANIFEST_ENTRY_CONTENT_MODIFIED: 'content',
  CARD_MANIFEST_ENTRY_RECURSION_DELAY_CLEARED: 'content',
  CARD_MANIFEST_ENTRY_TAVERN_OBSERVABLE_HASH_MISSING: 'coverage',
  CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS: 'matching',
  CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED: 'matching',
  CARD_MANIFEST_ENTRY_ENABLED_INVALID: 'matching',
  PACKAGE_RELEASE_NOT_IN_SNAPSHOT: 'content',
  PACKAGE_RELEASE_ARTIFACT_MISMATCH: 'content',
  PACKAGE_RELEASE_PACKAGE_CONTRADICTION: 'content',
  PACKAGE_RELEASE_ENTRY_CONTRADICTION: 'matching',
  PACKAGE_RELEASE_ENTRY_DUPLICATE: 'matching',
  PACKAGE_RELEASE_ENTRY_SOURCE_CONTRADICTION: 'matching',
  PACKAGE_RELEASE_DOCUMENT_MISSING: 'coverage',
  PACKAGE_RELEASE_ENTRY_MISSING: 'matching',
  PACKAGE_RELEASE_ENTRY_UNEXPECTED: 'matching',
  PACKAGE_RELEASE_ENTRY_KIND_MISMATCH: 'matching',
  PACKAGE_RELEASE_ENTRY_ENABLED_INVALID: 'matching',
  PACKAGE_RELEASE_WITHDRAWN_UNVERIFIED: 'coverage',
  PACKAGE_RELEASE_INELIGIBLE: 'relation',
  TAVERN_HOST_INCOMPATIBLE: 'environment',
  TAVERN_INSTALLATION_DRIFT: 'content',
  TAVERN_UNMANAGED_WORLDBOOK_ENTRIES: 'content',
  TAVERN_COMPONENT_SELECTION_RESET: 'content',
  TAVERN_INSTALLATION_RECOVERY_REQUIRED: 'content',
  TAVERN_ORPHAN_BINDING_MARKER: 'matching',
  TAVERN_OWNERSHIP_AMBIGUOUS: 'matching',
  TAVERN_PRIMARY_WORLDBOOK_UNREADABLE: 'coverage',
  TAVERN_RESOURCE_LIMIT_EXCEEDED: 'coverage',
  TAVERN_THIRD_PARTY_ENTRIES_SKIPPED: 'coverage',
  TAVERN_THIRD_PARTY_REGEXES_SKIPPED: 'coverage',
  TAVERN_THIRD_PARTY_EXTERNAL_REGEXES_SKIPPED: 'coverage',
  TAVERN_CAPTURE_NOTICE_UNRECOGNIZED: 'coverage',
  TAVERN_THIRD_PARTY_SCRIPTS_UNREADABLE: 'coverage',
  TAVERN_PRIMARY_WORLDBOOK_MISSING: 'coverage',
  TAVERN_EXTENSION_MISSING: 'environment',
  TAVERN_EXTENSION_DISABLED: 'environment',
  TAVERN_EXTENSION_VERSION_UNSUPPORTED: 'environment',
  TAVERN_RUNTIME_VERSION_UNVERIFIED: 'environment',
  TAVERN_RUNTIME_VERSION_UNSUPPORTED: 'environment',
  TAVERN_REGEX_EXTENSION_DISABLED: 'environment',
  TAVERN_CHARACTER_REGEX_NOT_ALLOWED: 'environment',
  TAVERN_EXTERNAL_REGEX_ID_CONFLICT: 'environment',
  TAVERN_CHARACTER_SCRIPTS_DISABLED: 'environment',
  TAVERN_SCRIPT_ACTIVATION_UNCONFIRMED: 'environment',
  TAVERN_COMPONENT_SELECTION_INVALID: 'environment',
  DEPENDENCY_UNSATISFIABLE: 'relation',
  DEPENDENCY_CONFLICT: 'relation',
  DEPENDENCY_CYCLE: 'relation',
  HARD_EXCLUSION_REQUIRED: 'relation',
  HARD_PIN_UNAVAILABLE: 'relation',
  RELEASE_INELIGIBLE: 'relation',
  RESOLUTION_RESULT_INVALID: 'coverage',
  DEPENDENCY_MISSING: 'relation',
  DEPENDENCY_RANGE_UNSATISFIED: 'relation',
  DECLARED_CONFLICT: 'relation',
  CORE_INCOMPATIBLE: 'relation',
  UNAVAILABLE_PACKAGE_RELEASE: 'content',
  PREPARED_ENTRY_NOT_UNIQUE: 'matching',
  MODIFIED_LOCAL_CONTENT: 'content',
  SOFT_CONTENT_CONFLICT: 'relation',
  EXTERNAL_SCOPE_UNVERIFIED: 'coverage',
  TAVERN_APPLY_SOURCE_UNVERIFIED: 'coverage',
  TAVERN_APPLY_PLAN_INVALID: 'matching',
  REPLACEMENT_TARGET_INVALID: 'content',
  REPLACEMENT_ORIGINAL_UNAVAILABLE: 'content',
  REPLACEMENT_PATCH_INVALID: 'content',
  REPLACEMENT_CONFLICT: 'content',
  REPLACEMENT_RESULT_INVALID: 'content',
  CHARACTER_POOL_SLOT_INVALID: 'content',
} as const satisfies Readonly<Record<
  LocalPreviewVerdictDiagnosticCode,
  LocalPreviewDiagnosticCategoryV1
>>;

function validReferences(
  graph: LocalPreviewDiagnosticGraphV1,
  evidence: LocalPreviewDiagnosticEvidenceV1,
): Readonly<{
  nodeIds: readonly string[];
  edgeIds: readonly string[];
  unresolvedRelationIds: readonly string[];
}> {
  const nodes = new Set(graph.nodes.map(({ nodeId }) => nodeId));
  const edges = new Set(graph.edges.map(({ edgeId }) => edgeId));
  const unresolved = new Set(graph.unresolvedRelations.map(({ relationId }) => relationId));
  return {
    nodeIds: uniqueSortedViewModelText(evidence.nodeIds.filter((id) => nodes.has(id))),
    edgeIds: uniqueSortedViewModelText(evidence.edgeIds.filter((id) => edges.has(id))),
    unresolvedRelationIds: uniqueSortedViewModelText(
      (evidence.unresolvedRelationIds ?? []).filter((id) => unresolved.has(id)),
    ),
  };
}

function derivedConflictReferences(
  graph: LocalPreviewDiagnosticGraphV1,
): Readonly<{
  nodeIds: readonly string[];
  edgeIds: readonly string[];
  unresolvedRelationIds: readonly string[];
}> {
  const conflictEdges = graph.edges.filter(({ attention }) => attention === 'conflict');
  return {
    nodeIds: uniqueSortedViewModelText(conflictEdges.flatMap(({ sourceNodeId, targetNodeId }) => (
      [sourceNodeId, targetNodeId]
    ))),
    edgeIds: uniqueSortedViewModelText(conflictEdges.map(({ edgeId }) => edgeId)),
    unresolvedRelationIds: Object.freeze([]),
  };
}

function derivedDependencyReferences(
  graph: LocalPreviewDiagnosticGraphV1,
  code:
    | 'DEPENDENCY_MISSING'
    | 'DEPENDENCY_RANGE_UNSATISFIED'
    | 'DEPENDENCY_CYCLE',
): ReturnType<typeof validReferences> {
  const cycleNodeIds = new Set(graph.nodes
    .filter(({ diagnosticCodes }) => diagnosticCodes.includes('DEPENDENCY_CYCLE'))
    .map(({ nodeId }) => nodeId));
  const edges = graph.edges.filter((edge) => {
    if (edge.kind !== 'dependency') return false;
    if (code === 'DEPENDENCY_CYCLE') {
      return cycleNodeIds.has(edge.sourceNodeId)
        && cycleNodeIds.has(edge.targetNodeId)
        && edge.declarations.proposed.length > 0;
    }
    return code === 'DEPENDENCY_RANGE_UNSATISFIED'
      && edge.satisfaction.proposed === 'unsatisfied';
  });
  const unresolved = code === 'DEPENDENCY_MISSING'
    ? graph.unresolvedRelations.filter((relation) => (
        relation.kind === 'dependency'
        && relation.attention === 'blocked'
        && relation.ranges.proposed !== null
      ))
    : [];
  return {
    nodeIds: uniqueSortedViewModelText([
      ...graph.nodes
        .filter(({ diagnosticCodes }) => diagnosticCodes.includes(code))
        .map(({ nodeId }) => nodeId),
      ...edges.flatMap(({ sourceNodeId, targetNodeId }) => [sourceNodeId, targetNodeId]),
      ...unresolved.map(({ declaredByNodeId }) => declaredByNodeId),
    ]),
    edgeIds: uniqueSortedViewModelText(edges.map(({ edgeId }) => edgeId)),
    unresolvedRelationIds: uniqueSortedViewModelText(
      unresolved.map(({ relationId }) => relationId),
    ),
  };
}

function referencesForCode(
  graph: LocalPreviewDiagnosticGraphV1,
  code: LocalPreviewVerdictDiagnosticCode,
  explicitCodes: ReadonlySet<LocalPreviewVerdictDiagnosticCode>,
  explicit: ReturnType<typeof validReferences> | null,
): ReturnType<typeof validReferences> {
  if (explicit && explicitCodes.has(code)) return explicit;
  const nodeIds = graph.nodes
    .filter(({ diagnosticCodes }) => diagnosticCodes.includes(code))
    .map(({ nodeId }) => nodeId);
  if (code === 'DEPENDENCY_CONFLICT' || code === 'DECLARED_CONFLICT') {
    return derivedConflictReferences(graph);
  }
  if (
    code === 'DEPENDENCY_MISSING'
    || code === 'DEPENDENCY_RANGE_UNSATISFIED'
    || code === 'DEPENDENCY_CYCLE'
  ) {
    return derivedDependencyReferences(graph, code);
  }
  if (code === 'UNAVAILABLE_PACKAGE_RELEASE') {
    nodeIds.push(...graph.nodes.filter(({ availability }) => (
      availability.proposed !== null && availability.proposed !== 'available'
    )).map(({ nodeId }) => nodeId));
  }
  return {
    nodeIds: uniqueSortedViewModelText(nodeIds),
    edgeIds: Object.freeze([]),
    unresolvedRelationIds: Object.freeze([]),
  };
}

function overlayState(
  verdict: LocalPreviewVerdictResultV1,
  hasConflict: boolean,
): LocalPreviewDiagnosticOverlayViewModelV1['state'] {
  if (verdict.status === 'no-verdict') {
    return verdict.reason === 'checking' ? 'checking' : 'no-verdict';
  }
  if (hasConflict) return 'conflict';
  if (verdict.verdict === 'invalid') return 'blocked';
  if (verdict.verdict === 'valid-with-warnings') return 'warning';
  return 'clear';
}

/** The state whose copy summarizes an overlay; the UI translates it. */
type LocalPreviewOverlayCopyStateV1 =
  | Exclude<LocalPreviewDiagnosticOverlayViewModelV1['state'], 'checking' | 'no-verdict'>
  | LocalPreviewNoVerdictReason;

export function localPreviewOverlayCopyStateV1(
  overlay: Pick<LocalPreviewDiagnosticOverlayViewModelV1, 'state'>,
  verdict: LocalPreviewVerdictResultV1,
): LocalPreviewOverlayCopyStateV1 {
  if (overlay.state === 'conflict') return 'conflict';
  if (verdict.status === 'no-verdict') return verdict.reason;
  if (overlay.state === 'blocked' || overlay.state === 'warning') return overlay.state;
  return 'clear';
}

/** One tone vocabulary for the surfaces that color a verdict: drawer bar, dock badge. */
export type LocalPreviewOverlayToneV1 = 'success' | 'warning' | 'danger' | 'neutral';

/**
 * The tone that belongs to the summary copy, so a recheck (which still shows the last stable findings) reads
 * neutral beside its "checking" description instead of claiming their old severity.
 */
export function localPreviewOverlayToneV1(
  overlay: Pick<LocalPreviewDiagnosticOverlayViewModelV1, 'state'>,
  verdict: LocalPreviewVerdictResultV1,
): LocalPreviewOverlayToneV1 {
  const state = localPreviewOverlayCopyStateV1(overlay, verdict);
  if (state === 'clear') return 'success';
  if (state === 'blocked' || state === 'conflict') return 'danger';
  if (state === 'warning') return 'warning';
  return 'neutral';
}

function requireUnsatisfiableDependencyExplanations(
  diagnosticCodes: readonly LocalPreviewVerdictDiagnosticCode[],
  diagnosticEvidence: LocalPreviewDiagnosticEvidenceV1 | null | undefined,
): readonly LocalPreviewResolutionExplanationV1[] {
  if (!diagnosticCodes.includes('DEPENDENCY_UNSATISFIABLE')) {
    return Object.freeze([]);
  }
  if (
    !diagnosticEvidence
    || !diagnosticEvidence.diagnosticCodes.includes('DEPENDENCY_UNSATISFIABLE')
    || diagnosticEvidence.explanations.length === 0
  ) {
    throw new TypeError(
      'An unsatisfiable dependency diagnostic requires explanation evidence',
    );
  }
  const seen = new Set<string>();
  for (const explanation of diagnosticEvidence.explanations) {
    const key = JSON.stringify(explanation);
    if (seen.has(key)) {
      throw new TypeError('Unsatisfiable dependency explanations must be unique');
    }
    seen.add(key);
  }
  return diagnosticEvidence.explanations;
}

/** Creates a bounded overlay without inventing node ownership for global findings. */
export function createLocalPreviewDiagnosticOverlayViewModelV1(
  input: LocalPreviewDiagnosticOverlayInputV1,
): LocalPreviewDiagnosticOverlayViewModelV1 {
  const diagnosticEvidence = input.diagnosticEvidence
    ? validReferences(input.graph, input.diagnosticEvidence)
    : null;
  const explicitConflict = input.minimumConflict
    ? validReferences(input.graph, input.minimumConflict)
    : null;
  const diagnosticEvidenceCodes = new Set(
    input.diagnosticEvidence?.diagnosticCodes ?? [],
  );
  const conflictEvidenceCodes = new Set(input.minimumConflict?.diagnosticCodes ?? []);
  const diagnosticCodes = uniqueSortedViewModelText([
    ...input.verdict.diagnosticCodes,
    ...(input.diagnosticEvidence?.diagnosticCodes ?? []),
    ...(input.minimumConflict?.diagnosticCodes ?? []),
  ]) as readonly LocalPreviewVerdictDiagnosticCode[];
  const unsatisfiableDependencyExplanations =
    requireUnsatisfiableDependencyExplanations(
      diagnosticCodes,
      input.diagnosticEvidence,
    );
  const items = diagnosticCodes.map((code): LocalPreviewDiagnosticOverlayItemV1 => {
    const subjects = (input.actualDiagnostics ?? [])
      .filter((diagnostic) => diagnostic.code === code)
      .flatMap((diagnostic) => diagnostic.subjects ?? []);
    const titleVariant = code === 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS'
      ? locatorDiagnosticTitleVariant(subjects) : null;
    const usesConflictEvidence = conflictEvidenceCodes.has(code);
    const explicitCodes = usesConflictEvidence
      ? conflictEvidenceCodes
      : diagnosticEvidenceCodes;
    const explicit = usesConflictEvidence
      ? explicitConflict
      : diagnosticEvidenceCodes.has(code) ? diagnosticEvidence : null;
    const references = referencesForCode(
      input.graph,
      code,
      explicitCodes,
      explicit,
    );
    const explanations = code === 'DEPENDENCY_UNSATISFIABLE'
      ? unsatisfiableDependencyExplanations
      : Object.freeze([]);
    const checkDetails = input.checkDetails?.[code];
    return {
      code,
      ...(titleVariant ? { titleVariant } : {}),
      severity: localPreviewVerdictDiagnosticEffectV1(code) === 'blocking'
        ? 'blocked' as const
        : 'warning' as const,
      ...references,
      explanations,
      ...(checkDetails === undefined
        ? presentLocalPreviewDiagnosticSubjects(subjects)
        : { details: checkDetails, omittedDetailCount: 0 }),
    };
  }).sort((left, right) => (
    Number(right.severity === 'blocked') - Number(left.severity === 'blocked')
    || compareViewModelText(left.code, right.code)
  ));
  const derived = derivedConflictReferences(input.graph);
  const conflictReferences = explicitConflict ?? derived;
  const hasConflict = derived.edgeIds.length > 0
    || conflictEvidenceCodes.has('DEPENDENCY_CONFLICT')
    || conflictEvidenceCodes.has('DECLARED_CONFLICT');
  const state = overlayState(input.verdict, hasConflict);
  const minimumConflict = hasConflict
    ? {
        explicit: explicitConflict !== null,
        ...conflictReferences,
      }
    : null;
  const highlightedNodeIds = uniqueSortedViewModelText(items.flatMap(({ nodeIds }) => nodeIds));
  const highlightedEdgeIds = uniqueSortedViewModelText(items.flatMap(({ edgeIds }) => edgeIds));
  const highlightedUnresolvedRelationIds = uniqueSortedViewModelText(items.flatMap(
    ({ unresolvedRelationIds }) => unresolvedRelationIds,
  ));
  return freezeLocalPreviewViewModel({
    state,
    ariaLive: 'polite' as const,
    items,
    minimumConflict,
    highlightedNodeIds,
    highlightedEdgeIds,
    highlightedUnresolvedRelationIds,
  }) as LocalPreviewDiagnosticOverlayViewModelV1;
}
