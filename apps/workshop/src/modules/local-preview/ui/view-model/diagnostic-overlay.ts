import {
  localPreviewVerdictDiagnosticEffectV1,
  type LocalPreviewVerdictDiagnosticCode,
  type LocalPreviewVerdictResultV1,
} from '@/modules/local-preview/domain';
import type { LocalPreviewActualDiagnosticV1 } from '@/modules/local-preview/domain/actual-state';

import { locatorDiagnosticTitle, presentLocalPreviewDiagnosticSubjects } from './diagnostic-subjects';
import { localPreviewNoVerdictPresentationV1 } from './no-verdict-presentation';
import {
  localPreviewResolutionExplanationMaxLengthV1,
  localPreviewViewModelTextMaxLengthV1,
} from './profile';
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
  explanations: readonly string[];
}>;

export type LocalPreviewDiagnosticOverlayItemV1 = Readonly<{
  code: LocalPreviewVerdictDiagnosticCode;
  severity: 'warning' | 'blocked';
  title: string;
  description: string;
  nodeIds: readonly string[];
  edgeIds: readonly string[];
  unresolvedRelationIds: readonly string[];
  explanations: readonly string[];
  details?: readonly string[];
  omittedDetailCount?: number;
  accessibleText: string;
}>;

export type LocalPreviewDiagnosticOverlayViewModelV1 = Readonly<{
  state:
    | 'clear'
    | 'checking'
    | 'no-verdict'
    | 'warning'
    | 'blocked'
    | 'conflict';
  title: string;
  description: string;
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
  accessibleText: string;
}>;

/**
 * Minimal graph read model consumed by diagnostics. Keeping this structural
 * port here prevents the overlay and full graph projector from depending on
 * each other's implementation modules.
 */
export type LocalPreviewDiagnosticGraphV1 = Readonly<{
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

export type LocalPreviewDiagnosticOverlayInputV1 = Readonly<{
  graph: LocalPreviewDiagnosticGraphV1;
  verdict: LocalPreviewVerdictResultV1;
  actualDiagnostics?: readonly LocalPreviewActualDiagnosticV1[];
  diagnosticEvidence?: LocalPreviewDiagnosticEvidenceV1 | null;
  minimumConflict?: LocalPreviewDiagnosticEvidenceV1 | null;
}>;

type DiagnosticPresentation = Readonly<{
  category: LocalPreviewDiagnosticCategoryV1;
  title: string;
  description: string;
}>;

export const localPreviewDiagnosticCategoryLabelsV1 = {
  content: "Content status",
  matching: "Entry identification",
  relation: "Dependencies",
  environment: "Tavern and plugins",
  coverage: "Check coverage",
} as const;

export type LocalPreviewDiagnosticCategoryV1 =
  keyof typeof localPreviewDiagnosticCategoryLabelsV1;

const componentSelectionRecovery = "Back up the current Tavern data first. Restore the character (including Regex), main worldbook, additional binding settings, and Workshop-managed worldbooks from the same valid complete backup, then read again. Reimporting only the character card cannot repair this record. If no backup is available, retain existing data and report the issue.";

export const localPreviewDiagnosticPresentationV1 = {
  CARD_MANIFEST_NAME_MISMATCH: {
    category: 'matching',
    title: "Character card type cannot be verified",
    description: "You can still view content, but built-in components cannot be adjusted yet.",
  },
  CARD_MANIFEST_ENTRY_CONTENT_MODIFIED: {
    category: 'content',
    title: "Built-in content modified",
    description: "These modifications are retained; you can continue adjusting.",
  },
  CARD_MANIFEST_ENTRY_TAVERN_OBSERVABLE_HASH_MISSING: {
    category: 'coverage',
    title: "Built-in content cannot be verified",
    description: "Verification data is unavailable. Try again after the directory is updated.",
  },
  CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS: {
    category: 'matching',
    title: "Entry cannot be uniquely located",
    description: "Check the entries listed below for duplicate worldbook UIDs or Regex UUIDs, then read the character again.",
  },
  CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED: {
    category: 'matching',
    title: "Matching entry not found",
    description: "Other content can still be checked.",
  },
  CARD_MANIFEST_ENTRY_ENABLED_INVALID: {
    category: 'matching',
    title: "Entry toggle unreadable",
    description: "Verify this item in SillyTavern.",
  },
  CARD_COMPONENT_SELECTION_INVALID: {
    category: 'content',
    title: "Component selection unreadable",
    description: componentSelectionRecovery,
  },
  CARD_COMPONENT_SELECTED_UNAVAILABLE: {
    category: 'content',
    title: "Selected component cannot be safely located",
    description: "This character card lacks a unique usable entry for the component. Restore the character card content first.",
  },
  CARD_COMPONENT_SELECTION_RESET: {
    category: 'content',
    title: "Component selection reset",
    description: "Component selections were reset for the new character card.",
  },
  PACKAGE_RELEASE_NOT_IN_SNAPSHOT: {
    category: 'content',
    title: "Extension version not found",
    description: "Refresh the page and select the character card again.",
  },
  PACKAGE_RELEASE_ARTIFACT_MISMATCH: {
    category: 'content',
    title: "Extension content differs from version records",
    description: "To prevent selecting the wrong version, adjustments are paused.",
  },
  PACKAGE_RELEASE_PACKAGE_CONTRADICTION: {
    category: 'content',
    title: "Multiple versions of the same extension",
    description: "Check the character card for duplicate version information.",
  },
  PACKAGE_RELEASE_ENTRY_CONTRADICTION: {
    category: 'matching',
    title: "Entry ownership is ambiguous",
    description: "The version that owns this content cannot be determined.",
  },
  PACKAGE_RELEASE_ENTRY_DUPLICATE: {
    category: 'matching',
    title: "Duplicate entries found",
    description: "The same content appears multiple times in the character card.",
  },
  PACKAGE_RELEASE_ENTRY_SOURCE_CONTRADICTION: {
    category: 'matching',
    title: "Entry differs from extension records",
    description: "The content type or source cannot be verified.",
  },
  PACKAGE_RELEASE_DOCUMENT_MISSING: {
    category: 'coverage',
    title: "Extension content has not finished loading",
    description: "Retry later.",
  },
  PACKAGE_RELEASE_ENTRY_MISSING: {
    category: 'matching',
    title: "Extension content is missing",
    description: "The character card does not contain all entries required by this version.",
  },
  PACKAGE_RELEASE_ENTRY_UNEXPECTED: {
    category: 'matching',
    title: "Extension has extra content",
    description: "The character card entries differ from this version.",
  },
  PACKAGE_RELEASE_ENTRY_KIND_MISMATCH: {
    category: 'matching',
    title: "Entry type mismatch",
    description: "The character card entry type differs from this version.",
  },
  PACKAGE_RELEASE_ENTRY_ENABLED_INVALID: {
    category: 'matching',
    title: "Entry toggle unreadable",
    description: "Verify in SillyTavern before adjusting.",
  },
  PACKAGE_RELEASE_WITHDRAWN_UNVERIFIED: {
    category: 'coverage',
    title: "Withdrawn version cannot be verified",
    description: "This version cannot be included in new adjustments.",
  },
  TAVERN_HOST_INCOMPATIBLE: {
    category: 'environment',
    title: "Current Tavern cannot be read safely",
    description: "Update Tavern and the required plugins, then read the character again.",
  },
  TAVERN_INSTALLATION_DRIFT: {
    category: 'content',
    title: "Workshop installation content changed",
    description: "Your local changes will be kept.",
  },
  TAVERN_INSTALLATION_RECOVERY_REQUIRED: {
    category: 'content',
    title: "Workshop installation content incomplete",
    description: "Review the plan before applying it. Missing content or worldbook bindings will be restored.",
  },
  TAVERN_ORPHAN_BINDING_MARKER: {
    category: 'matching',
    title: "An installed worldbook is not bound to this character",
    description: "Review the details. Verified worldbook bindings will be restored when you apply the plan.",
  },
  TAVERN_OWNERSHIP_AMBIGUOUS: {
    category: 'matching',
    title: "Workshop local installation cannot be verified",
    description: "Some worldbooks could not be verified. Nothing was changed; check the details before continuing.",
  },
  TAVERN_PRIMARY_WORLDBOOK_UNREADABLE: {
    category: 'coverage',
    title: "Main worldbook read incomplete",
    description: "A complete preview cannot be generated. Check the current character in Tavern and retry.",
  },
  TAVERN_RESOURCE_LIMIT_EXCEEDED: {
    category: 'coverage',
    title: "Character content is too large to check",
    description: "No changes will be applied. Reduce the content and try again.",
  },
  TAVERN_EXTENSION_MISSING: {
    category: 'environment',
    title: "Required character card plugin missing",
    description: "Install the plugins declared by the character card in SillyTavern first.",
  },
  TAVERN_EXTENSION_DISABLED: {
    category: 'environment',
    title: "Required character card plugin disabled",
    description: "Enable the required plugin in SillyTavern first.",
  },
  TAVERN_EXTENSION_VERSION_UNSUPPORTED: {
    category: 'environment',
    title: "Plugin version incompatible",
    description: "Update or replace it with a version supported by the character card.",
  },
  TAVERN_RUNTIME_VERSION_UNVERIFIED: {
    category: 'environment',
    title: "SillyTavern version cannot be verified",
    description: "Check that SillyTavern and Tavern Helper are running, then reopen Workshop and read the character again.",
  },
  TAVERN_RUNTIME_VERSION_UNSUPPORTED: {
    category: 'environment',
    title: "SillyTavern version unsupported",
    description: "Update to a SillyTavern version supported by Workshop and retry.",
  },
  TAVERN_REGEX_EXTENSION_DISABLED: {
    category: 'environment',
    title: "Character Regex will not run",
    description: "Enable the Regex extension in SillyTavern first.",
  },
  TAVERN_CHARACTER_REGEX_NOT_ALLOWED: {
    category: 'environment',
    title: "Regex is not allowed for this character",
    description: "Allow Regex to run for the current character in SillyTavern.",
  },
  TAVERN_EXTERNAL_REGEX_ID_CONFLICT: {
    category: 'environment',
    title: "Regex identifier conflict",
    description: "Global or preset Regex uses the same identifier as character card Regex.",
  },
  TAVERN_COMPONENT_SELECTION_INVALID: {
    category: 'environment',
    title: "Saved component selection is invalid",
    description: componentSelectionRecovery,
  },
  DEPENDENCY_UNSATISFIABLE: {
    category: 'relation',
    title: "No compatible version combination found",
    description: "Change versions, restore required installation items, or adjust the selection.",
  },
  DEPENDENCY_CONFLICT: {
    category: 'relation',
    title: "Selected content conflicts",
    description: "Remove one item or select another version.",
  },
  DEPENDENCY_CYCLE: {
    category: 'relation',
    title: "These extensions depend on each other",
    description: "The loading order cannot be determined. Adjust the selection.",
  },
  HARD_EXCLUSION_REQUIRED: {
    category: 'relation',
    title: "Removed content is still required",
    description: "Keep it, or remove the extensions that depend on it.",
  },
  HARD_PIN_UNAVAILABLE: {
    category: 'relation',
    title: "Locked version unavailable",
    description: "Unpin it or choose another version.",
  },
  RESOLUTION_RESULT_INVALID: {
    category: 'coverage',
    title: "This adjustment cannot be checked automatically",
    description: "This adjustment was not applied. Run the checks again.",
  },
  DEPENDENCY_MISSING: {
    category: 'relation',
    title: "Required content missing",
    description: "Add the required extension or component first.",
  },
  DEPENDENCY_RANGE_UNSATISFIED: {
    category: 'relation',
    title: "Required version incompatible",
    description: "Select a version that meets the requirements.",
  },
  DECLARED_CONFLICT: {
    category: 'relation',
    title: "Enabled content conflicts",
    description: "Review the highlighted graph relations.",
  },
  CORE_INCOMPATIBLE: {
    category: 'relation',
    title: "Incompatible with the current character card version",
    description: "Choose another extension version or update the character card.",
  },
  UNAVAILABLE_PACKAGE_RELEASE: {
    category: 'content',
    title: "Selection includes unavailable versions",
    description: "Remove withdrawn or delisted versions.",
  },
  PREPARED_ENTRY_NOT_UNIQUE: {
    category: 'matching',
    title: "Entries to adjust cannot be determined",
    description: "Resolve duplicate or similar content first.",
  },
  MODIFIED_LOCAL_CONTENT: {
    category: 'content',
    title: "Extension content has local modifications",
    description: "These modifications are retained and can be reviewed in the adjustment differences.",
  },
  SOFT_CONTENT_CONFLICT: {
    category: 'relation',
    title: "Some content may interact",
    description: "You can continue using it; verify the effects in SillyTavern.",
  },
  EXTERNAL_SCOPE_UNVERIFIED: {
    category: 'coverage',
    title: "Verify the effects in SillyTavern",
    description: "Some Tavern or plugin settings could not be checked. Test the result in SillyTavern.",
  },
} as const satisfies Readonly<Record<
  LocalPreviewVerdictDiagnosticCode,
  DiagnosticPresentation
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

function overlayCopy(
  verdict: LocalPreviewVerdictResultV1,
  state: LocalPreviewDiagnosticOverlayViewModelV1['state'],
  diagnosticCount: number,
): readonly [string, string] {
  if (state === 'conflict') {
    return ["Conflicts found", "Resolve the highlighted conflicts below."];
  }
  if (verdict.status === 'no-verdict') {
    const presentation = localPreviewNoVerdictPresentationV1[verdict.reason];
    return [presentation.title, presentation.description];
  }
  if (state === 'blocked') return ["Cannot continue yet", "Resolve the issues below first."];
  if (state === 'warning') {
    return [`${diagnosticCount} items need attention`, "You can continue adjusting."];
  }
  return ["Checks completed", "No issues found."];
}

function requireUnsatisfiableDependencyExplanations(
  diagnosticCodes: readonly LocalPreviewVerdictDiagnosticCode[],
  diagnosticEvidence: LocalPreviewDiagnosticEvidenceV1 | null | undefined,
): readonly string[] {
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
    if (
      typeof explanation !== 'string'
      || explanation.length === 0
      || explanation.length > localPreviewResolutionExplanationMaxLengthV1
      || seen.has(explanation)
    ) {
      throw new TypeError(
        'Unsatisfiable dependency explanations must be unique bounded text',
      );
    }
    seen.add(explanation);
  }
  return diagnosticEvidence.explanations;
}

function requireBoundedViewModelText(value: string): string {
  if (value.length === 0 || value.length > localPreviewViewModelTextMaxLengthV1) {
    throw new TypeError('Local preview view-model text exceeds its profile');
  }
  return value;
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
    const presentation = {
      ...localPreviewDiagnosticPresentationV1[code],
      ...(code === 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS'
        ? { title: locatorDiagnosticTitle(subjects) } : {}),
    };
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
    const explanationText = explanations.length > 0
      ? `These requirements cannot be satisfied together. ${explanations.join('')}`
      : '';
    return {
      code,
      ...presentation,
      severity: localPreviewVerdictDiagnosticEffectV1(code) === 'warning'
        ? 'warning' as const
        : 'blocked' as const,
      ...references,
      explanations,
      ...presentLocalPreviewDiagnosticSubjects(subjects),
      accessibleText: requireBoundedViewModelText(
        `${presentation.title}。${explanationText}${presentation.description}`,
      ),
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
  const [title, description] = overlayCopy(input.verdict, state, items.length);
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
  const resolutionExplanationText = items.find(({ code }) => (
    code === 'DEPENDENCY_UNSATISFIABLE'
  ))?.explanations.join('') ?? '';
  return freezeLocalPreviewViewModel({
    state,
    title,
    description,
    ariaLive: 'polite' as const,
    items,
    minimumConflict,
    highlightedNodeIds,
    highlightedEdgeIds,
    highlightedUnresolvedRelationIds,
    accessibleText: requireBoundedViewModelText(
      `${title}。${description}${items.length > 0 ? `${items.length} notices in total.` : ''}${resolutionExplanationText}`,
    ),
  }) as LocalPreviewDiagnosticOverlayViewModelV1;
}
