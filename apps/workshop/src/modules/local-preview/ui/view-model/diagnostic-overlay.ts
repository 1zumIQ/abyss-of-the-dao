import {
  localPreviewVerdictDiagnosticEffectV1,
  type LocalPreviewVerdictDiagnosticCode,
  type LocalPreviewVerdictResultV1,
} from '@/modules/local-preview/domain';
import type { LocalPreviewActualDiagnosticV1 } from '@/modules/local-preview/domain/actual-state';

import { locatorDiagnosticTitle, presentLocalPreviewDiagnosticSubjects } from './diagnostic-subjects';
import { localPreviewNoVerdictPresentationV1 } from './no-verdict-presentation';
import {
  assertLocalPreviewViewModelProfileV1,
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
  content: '内容状态',
  matching: '条目识别',
  relation: '依赖关系',
  environment: '运行环境',
  coverage: '检查范围',
} as const;

export type LocalPreviewDiagnosticCategoryV1 =
  keyof typeof localPreviewDiagnosticCategoryLabelsV1;

const componentSelectionRecovery = '请先备份当前 Tavern 数据，再从同一次正常的完整备份恢复角色（含 Regex）、主世界书、附加绑定设置及 Workshop 受管世界书，然后重新读取。仅重新导入角色卡无法修复此记录；没有可用备份时请保留现有数据并反馈问题。';

export const localPreviewDiagnosticPresentationV1 = {
  CARD_MANIFEST_NAME_MISMATCH: {
    category: 'matching',
    title: '无法确认角色卡类型',
    description: '仍可查看内容，但暂时不能调整内置组件。',
  },
  CARD_MANIFEST_ENTRY_CONTENT_MODIFIED: {
    category: 'content',
    title: '内置内容有改动',
    description: '这些改动会保留，本项提示不阻止继续调整。',
  },
  CARD_MANIFEST_ENTRY_TAVERN_OBSERVABLE_HASH_MISSING: {
    category: 'coverage',
    title: '目录缺少 Tavern 内容指纹',
    description: '当前 Registry 无法核验这些内置内容；更新 Registry 后可恢复精确检查。',
  },
  CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS: {
    category: 'matching',
    title: '无法唯一定位条目',
    description: '请根据下方 ID、名称和候选位置核对条目。主世界书要求 ID 唯一且标题首行与预期名称相等；角色 Regex 要求 ID 与完整名称唯一匹配。修正后重新读取，导入文件请重新选择文件。',
  },
  CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED: {
    category: 'matching',
    title: '找不到对应条目',
    description: '其他内容仍可继续检查。',
  },
  CARD_MANIFEST_ENTRY_ENABLED_INVALID: {
    category: 'matching',
    title: '无法读取条目开关',
    description: '请在 SillyTavern 中确认这一项。',
  },
  CARD_COMPONENT_SELECTION_INVALID: {
    category: 'content',
    title: '无法读取组件选择',
    description: componentSelectionRecovery,
  },
  CARD_COMPONENT_SELECTED_UNAVAILABLE: {
    category: 'content',
    title: '已选组件无法安全定位',
    description: '当前角色卡缺少这个组件的唯一可用条目，请先恢复角色卡内容。',
  },
  CARD_COMPONENT_SELECTION_RESET: {
    category: 'content',
    title: '已重置组件选择',
    description: '旧角色卡的组件选择已清空，将按当前角色卡与扩展依赖从零检查。',
  },
  PACKAGE_RELEASE_NOT_IN_SNAPSHOT: {
    category: 'content',
    title: '找不到这个扩展版本',
    description: '请刷新页面后重新选择角色卡。',
  },
  PACKAGE_RELEASE_ARTIFACT_MISMATCH: {
    category: 'content',
    title: '扩展内容与版本记录不一致',
    description: '为避免选错版本，本次不会继续调整。',
  },
  PACKAGE_RELEASE_PACKAGE_CONTRADICTION: {
    category: 'content',
    title: '同一扩展出现多个版本',
    description: '请检查角色卡中的重复版本信息。',
  },
  PACKAGE_RELEASE_ENTRY_CONTRADICTION: {
    category: 'matching',
    title: '条目归属不明确',
    description: '无法确定这项内容属于哪个版本。',
  },
  PACKAGE_RELEASE_ENTRY_DUPLICATE: {
    category: 'matching',
    title: '发现重复条目',
    description: '同一项内容在角色卡中出现了多次。',
  },
  PACKAGE_RELEASE_ENTRY_SOURCE_CONTRADICTION: {
    category: 'matching',
    title: '条目与扩展记录不一致',
    description: '这项内容的类型或来源无法确认。',
  },
  PACKAGE_RELEASE_DOCUMENT_MISSING: {
    category: 'coverage',
    title: '扩展内容尚未读取完成',
    description: '请稍后重试。',
  },
  PACKAGE_RELEASE_ENTRY_MISSING: {
    category: 'matching',
    title: '扩展缺少内容',
    description: '角色卡中没有找到这个版本应包含的全部条目。',
  },
  PACKAGE_RELEASE_ENTRY_UNEXPECTED: {
    category: 'matching',
    title: '扩展包含额外内容',
    description: '角色卡中的条目与这个版本不一致。',
  },
  PACKAGE_RELEASE_ENTRY_KIND_MISMATCH: {
    category: 'matching',
    title: '条目类型不一致',
    description: '角色卡中的条目类型与这个版本不一致。',
  },
  PACKAGE_RELEASE_ENTRY_ENABLED_INVALID: {
    category: 'matching',
    title: '无法读取条目开关',
    description: '请在 SillyTavern 中确认后再调整。',
  },
  PACKAGE_RELEASE_WITHDRAWN_UNVERIFIED: {
    category: 'coverage',
    title: '无法确认已撤回的版本',
    description: '这个版本不能加入新的调整。',
  },
  TAVERN_HOST_INCOMPATIBLE: {
    category: 'environment',
    title: '当前 Tavern 无法安全读取',
    description: '请更新 Tavern 与所需插件后重新读取角色。',
  },
  TAVERN_INSTALLATION_DRIFT: {
    category: 'content',
    title: 'Workshop 安装内容已变化',
    description: '本地条目与安装记录不一致；本次不会覆盖这些内容。',
  },
  TAVERN_INSTALLATION_RECOVERY_REQUIRED: {
    category: 'content',
    title: '上次安装尚未完成',
    description: '已找到上次未完成的安装记录。请检查当前方案，确认后可继续完成安装。',
  },
  TAVERN_ORPHAN_BINDING_MARKER: {
    category: 'matching',
    title: '发现未绑定的 Workshop 记录',
    description: '发现带有当前角色安装记录的世界书，但它尚未绑定到角色。请查看诊断详情；只有确认可安全使用的安装才会在应用方案时补齐绑定。',
  },
  TAVERN_OWNERSHIP_AMBIGUOUS: {
    category: 'matching',
    title: '无法确认 Workshop 本地安装',
    description: '无法确定哪些世界书可安全用于当前安装，本次不会写入酒馆。请查看详情中的世界书名称和原因；如无法处理，可携带这些诊断反馈问题。',
  },
  TAVERN_PRIMARY_WORLDBOOK_UNREADABLE: {
    category: 'coverage',
    title: '主世界书读取不完整',
    description: '无法形成完整预览；请在 Tavern 中检查当前角色后重试。',
  },
  TAVERN_RESOURCE_LIMIT_EXCEEDED: {
    category: 'coverage',
    title: '当前角色内容超出安全检查范围',
    description: '本次不会继续解析或写入 Tavern。',
  },
  TAVERN_EXTENSION_MISSING: {
    category: 'environment',
    title: '缺少角色卡所需插件',
    description: '请先在 SillyTavern 中安装角色卡声明的插件。',
  },
  TAVERN_EXTENSION_DISABLED: {
    category: 'environment',
    title: '角色卡所需插件未启用',
    description: '请先在 SillyTavern 中启用对应插件。',
  },
  TAVERN_EXTENSION_VERSION_UNSUPPORTED: {
    category: 'environment',
    title: '插件版本不兼容',
    description: '请更新或更换为角色卡支持的插件版本。',
  },
  TAVERN_RUNTIME_VERSION_UNVERIFIED: {
    category: 'environment',
    title: '无法确认 SillyTavern 版本',
    description: '版本信息未读取完成，尚不能判断是否兼容。请检查 SillyTavern 与酒馆助手是否正常运行，重新打开 Workshop 后重新读取；持续失败时请反馈问题。',
  },
  TAVERN_RUNTIME_VERSION_UNSUPPORTED: {
    category: 'environment',
    title: 'SillyTavern 版本不受支持',
    description: '请更新到 Workshop 支持的 SillyTavern 版本后重试。',
  },
  TAVERN_REGEX_EXTENSION_DISABLED: {
    category: 'environment',
    title: '角色 Regex 当前不会运行',
    description: '请先在 SillyTavern 中启用 Regex 扩展。',
  },
  TAVERN_CHARACTER_REGEX_NOT_ALLOWED: {
    category: 'environment',
    title: '当前角色尚未允许 Regex',
    description: '请在 SillyTavern 中允许当前角色运行 Regex。',
  },
  TAVERN_EXTERNAL_REGEX_ID_CONFLICT: {
    category: 'environment',
    title: 'Regex 标识发生冲突',
    description: '全局或预设 Regex 与角色卡 Regex 使用了相同标识。',
  },
  TAVERN_COMPONENT_SELECTION_INVALID: {
    category: 'environment',
    title: '保存的组件选择无效',
    description: componentSelectionRecovery,
  },
  DEPENDENCY_UNSATISFIABLE: {
    category: 'relation',
    title: '找不到兼容的版本组合',
    description: '请更换版本、恢复需要的安装项或调整选择。',
  },
  DEPENDENCY_CONFLICT: {
    category: 'relation',
    title: '选择的内容存在冲突',
    description: '请移除其中一项或更换版本。',
  },
  DEPENDENCY_CYCLE: {
    category: 'relation',
    title: '这些扩展互相依赖',
    description: '无法确定加载顺序，请调整选择。',
  },
  HARD_EXCLUSION_REQUIRED: {
    category: 'relation',
    title: '已移除的内容仍被需要',
    description: '请保留它，或移除依赖它的扩展。',
  },
  HARD_PIN_UNAVAILABLE: {
    category: 'relation',
    title: '锁定的版本不可用',
    description: '请取消锁定或选择其他版本。',
  },
  RESOLUTION_RESULT_INVALID: {
    category: 'coverage',
    title: '无法自动检查这项调整',
    description: '本次调整尚未应用，无法生成可用方案。请重新检查；持续失败时请反馈问题。',
  },
  DEPENDENCY_MISSING: {
    category: 'relation',
    title: '缺少必需内容',
    description: '请先加入所需的扩展或组件。',
  },
  DEPENDENCY_RANGE_UNSATISFIED: {
    category: 'relation',
    title: '前置版本不兼容',
    description: '请更换为符合要求的版本。',
  },
  DECLARED_CONFLICT: {
    category: 'relation',
    title: '启用的内容互相冲突',
    description: '请查看图中标出的关系。',
  },
  CORE_INCOMPATIBLE: {
    category: 'relation',
    title: '与当前角色卡版本不兼容',
    description: '请更换扩展版本，或升级角色卡。',
  },
  UNAVAILABLE_PACKAGE_RELEASE: {
    category: 'content',
    title: '选择中包含不可用版本',
    description: '请移除已撤回或下架的版本。',
  },
  PREPARED_ENTRY_NOT_UNIQUE: {
    category: 'matching',
    title: '无法确定要调整的条目',
    description: '请先处理重复或相似内容。',
  },
  MODIFIED_LOCAL_CONTENT: {
    category: 'content',
    title: '扩展内容有本地修改',
    description: '这些修改会保留，可在调整差异中查看。',
  },
  SOFT_CONTENT_CONFLICT: {
    category: 'relation',
    title: '有些内容可能互相影响',
    description: '可以继续使用，建议在 SillyTavern 中确认效果。',
  },
  EXTERNAL_SCOPE_UNVERIFIED: {
    category: 'coverage',
    title: '请在 SillyTavern 中确认效果',
    description: '当前 Tavern 未提供完整的 Regex、插件或运行环境状态。',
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
    return ['发现冲突', '请处理下方标出的冲突。'];
  }
  if (verdict.status === 'no-verdict') {
    const presentation = localPreviewNoVerdictPresentationV1[verdict.reason];
    return [presentation.title, presentation.description];
  }
  if (state === 'blocked') return ['暂时无法继续', '请先处理阻断项；下方提醒本身不阻止继续调整。'];
  if (state === 'warning') {
    return [`${diagnosticCount} 项需留意`, '这些提示不影响继续调整。'];
  }
  return ['检查完成', '没有发现问题。'];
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
  assertLocalPreviewViewModelProfileV1(
    'diagnostics',
    new Set([
      ...input.verdict.diagnosticCodes,
      ...(input.diagnosticEvidence?.diagnosticCodes ?? []),
      ...(input.minimumConflict?.diagnosticCodes ?? []),
    ]).size,
  );
  for (const evidence of [input.diagnosticEvidence, input.minimumConflict]) {
    if (!evidence) continue;
    assertLocalPreviewViewModelProfileV1(
      'diagnosticExplanations',
      evidence.explanations.length,
    );
    assertLocalPreviewViewModelProfileV1(
      'minimumConflictNodeIds',
      evidence.nodeIds.length,
    );
    assertLocalPreviewViewModelProfileV1(
      'minimumConflictEdgeIds',
      evidence.edgeIds.length,
    );
    assertLocalPreviewViewModelProfileV1(
      'minimumConflictUnresolvedRelationIds',
      evidence.unresolvedRelationIds?.length ?? 0,
    );
  }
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
      ? `以下条件无法同时满足。${explanations.join('')}`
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
      `${title}。${description}${items.length > 0 ? `共 ${items.length} 项提示。` : ''}${resolutionExplanationText}`,
    ),
  }) as LocalPreviewDiagnosticOverlayViewModelV1;
}
