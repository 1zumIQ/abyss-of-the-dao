import type {
  LocalPreviewNoVerdictReason,
  LocalPreviewVerdictDiagnosticCode,
  LocalPreviewVerdictResultV1,
} from '@/modules/local-preview/domain';

import type { LocalPreviewGraphViewModelV1 } from './graph';
import { assertLocalPreviewViewModelProfileV1 } from './profile';
import {
  compareViewModelText,
  freezeLocalPreviewViewModel,
  uniqueSortedViewModelText,
} from './shared';

export type LocalPreviewMinimumConflictSetV1 = Readonly<{
  diagnosticCodes: readonly LocalPreviewVerdictDiagnosticCode[];
  nodeIds: readonly string[];
  edgeIds: readonly string[];
  unresolvedRelationIds?: readonly string[];
}>;

export type LocalPreviewDiagnosticOverlayItemV1 = Readonly<{
  code: LocalPreviewVerdictDiagnosticCode;
  severity: 'warning' | 'blocked';
  title: string;
  description: string;
  nodeIds: readonly string[];
  edgeIds: readonly string[];
  unresolvedRelationIds: readonly string[];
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

export type LocalPreviewDiagnosticOverlayInputV1 = Readonly<{
  graph: LocalPreviewGraphViewModelV1;
  verdict: LocalPreviewVerdictResultV1;
  minimumConflict?: LocalPreviewMinimumConflictSetV1 | null;
}>;

type DiagnosticPresentation = Readonly<{
  severity: LocalPreviewDiagnosticOverlayItemV1['severity'];
  title: string;
  description: string;
}>;

export const localPreviewDiagnosticPresentationV1 = {
  CARD_MANIFEST_NAME_MISMATCH: {
    severity: 'blocked',
    title: '暂时无法识别这张角色卡',
    description: '可继续查看本地内容，但无法完成角色卡组件检查。',
  },
  CARD_MANIFEST_ENTRY_CONTENT_MODIFIED: {
    severity: 'warning',
    title: '内置条目已修改',
    description: '已保留本地修改，建议在调整前核对内容。',
  },
  CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS: {
    severity: 'warning',
    title: '内置条目匹配不唯一',
    description: '系统不会猜测要修改的本地条目。',
  },
  CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED: {
    severity: 'warning',
    title: '未找到对应的内置条目',
    description: '其它已稳定匹配的组件仍可继续检查。',
  },
  CARD_MANIFEST_ENTRY_ENABLED_INVALID: {
    severity: 'warning',
    title: '无法确认内置条目开关',
    description: '该条目的开关状态需要人工核对。',
  },
  PACKAGE_RELEASE_NOT_IN_SNAPSHOT: {
    severity: 'blocked',
    title: '当前内容中没有这个版本',
    description: '请完整刷新后重新选择角色卡文件。',
  },
  PACKAGE_RELEASE_ARTIFACT_MISMATCH: {
    severity: 'blocked',
    title: '包版本的内容身份不一致',
    description: '不能把该本地内容当作已发布的对应版本。',
  },
  PACKAGE_RELEASE_PACKAGE_CONTRADICTION: {
    severity: 'blocked',
    title: '同一个包出现互相矛盾的版本',
    description: '需要先处理角色卡内的重复或矛盾标记。',
  },
  PACKAGE_RELEASE_ENTRY_CONTRADICTION: {
    severity: 'blocked',
    title: '包条目标记互相矛盾',
    description: '同一条目无法归属到唯一的精确版本。',
  },
  PACKAGE_RELEASE_ENTRY_DUPLICATE: {
    severity: 'blocked',
    title: '包条目重复',
    description: '每个已发布条目必须在文件中恰好出现一次。',
  },
  PACKAGE_RELEASE_ENTRY_SOURCE_CONTRADICTION: {
    severity: 'blocked',
    title: '包条目来源矛盾',
    description: '本地条目的类型或来源无法与发布内容一致对应。',
  },
  PACKAGE_RELEASE_DOCUMENT_MISSING: {
    severity: 'blocked',
    title: '包内容还未读取完成',
    description: '在完整验证发布文档前不会给出有效结论。',
  },
  PACKAGE_RELEASE_ENTRY_MISSING: {
    severity: 'blocked',
    title: '缺少包声明的条目',
    description: '测试文件中必须包含该版本的完整条目集。',
  },
  PACKAGE_RELEASE_ENTRY_UNEXPECTED: {
    severity: 'blocked',
    title: '发现包未声明的条目',
    description: '本地条目集与该精确版本的声明不一致。',
  },
  PACKAGE_RELEASE_ENTRY_KIND_MISMATCH: {
    severity: 'blocked',
    title: '包条目类型不一致',
    description: '本地条目类型与发布文档的声明不符。',
  },
  PACKAGE_RELEASE_ENTRY_ENABLED_INVALID: {
    severity: 'blocked',
    title: '无法读取包条目开关',
    description: '需要可验证的开关状态才能完成调整检查。',
  },
  PACKAGE_RELEASE_WITHDRAWN_UNVERIFIED: {
    severity: 'blocked',
    title: '已下架包的内容无法完整验证',
    description: '可使用历史关系做诊断，但它不能进入有效方案。',
  },
  DEPENDENCY_UNSATISFIABLE: {
    severity: 'blocked',
    title: '依赖条件无法同时满足',
    description: '请调整包版本、移除意图或开关后重新检查。',
  },
  DEPENDENCY_CONFLICT: {
    severity: 'blocked',
    title: '选择的内容存在冲突',
    description: '冲突不会被自动关闭或强制忽略。',
  },
  DEPENDENCY_CYCLE: {
    severity: 'blocked',
    title: '依赖形成了循环',
    description: '循环中的内容无法生成确定的加载顺序。',
  },
  DISABLED_DEPENDENCY_REQUIRED: {
    severity: 'blocked',
    title: '需要一个已停用的前置',
    description: '系统不会代替用户自动启用，需明确选择后重新检查。',
  },
  HARD_EXCLUSION_REQUIRED: {
    severity: 'blocked',
    title: '已移除的内容仍被需要',
    description: '依赖解析不会把用户已明确移除的包偷偷加回。',
  },
  HARD_PIN_UNAVAILABLE: {
    severity: 'blocked',
    title: '已锁定的版本不可用',
    description: '请取消锁定或明确选择另一个可用版本。',
  },
  RESOLUTION_RESULT_INVALID: {
    severity: 'blocked',
    title: '调整结果未通过完整性检查',
    description: '未通过的部分结果不会进入当前预览。',
  },
  DEPENDENCY_MISSING: {
    severity: 'blocked',
    title: '缺少必需的前置',
    description: '依赖目标不在当前完整状态中。',
  },
  DEPENDENCY_RANGE_UNSATISFIED: {
    severity: 'blocked',
    title: '前置版本不满足要求',
    description: '当前精确版本不在声明的版本范围内。',
  },
  DECLARED_CONFLICT: {
    severity: 'blocked',
    title: '启用的内容命中冲突声明',
    description: '冲突关系已在合并图中标出。',
  },
  CORE_INCOMPATIBLE: {
    severity: 'blocked',
    title: '与当前角色卡版本不兼容',
    description: '包或组件对核心版本的要求未满足。',
  },
  UNAVAILABLE_PACKAGE_RELEASE: {
    severity: 'blocked',
    title: '方案中仍有不可用的包版本',
    description: '已撤回或已下架的内容不能形成新的有效方案。',
  },
  PREPARED_ENTRY_NOT_UNIQUE: {
    severity: 'blocked',
    title: '准备调整的条目无法唯一定位',
    description: '在无法确认唯一本地目标时，系统不会进行猜测性修改。',
  },
  MODIFIED_LOCAL_CONTENT: {
    severity: 'warning',
    title: '本地包内容已修改',
    description: '包身份仍保留，内容差异会在统一预览中展开。',
  },
  SOFT_CONTENT_CONFLICT: {
    severity: 'warning',
    title: '发现内容级风险',
    description: '这不是可执行的强制冲突，但建议人工核对。',
  },
  EXTERNAL_SCOPE_UNVERIFIED: {
    severity: 'warning',
    title: '外部运行环境尚未验证',
    description: '当前只能确认角色卡文件内可见的范围。',
  },
} as const satisfies Readonly<Record<
  LocalPreviewVerdictDiagnosticCode,
  DiagnosticPresentation
>>;

const noVerdictPresentation = {
  checking: ['正在检查', '完整结论将在依赖、内容和范围检查全部完成后显示。'],
  'pending-card-context': ['还需要选择角色卡', '当前可检查包与包之间的关系，选择本地文件后才能完成组件检查。'],
  'unsupported-card': ['暂时无法完成角色卡检查', '可继续查看本地内容和已识别包的历史关系。'],
  'package-release-not-in-snapshot': ['需要刷新内容', '当前固定的公开内容中没有本地识别到的版本。'],
  'snapshot-expired': ['内容需要刷新后才能继续调整', '已有预览保留为只读，完整刷新后请重新选择角色卡。'],
  cancelled: ['检查已取消', '已有的完整预览保留，本次未完成结果不会覆盖它。'],
  'network-incomplete': ['检查还未完成', '部分公开内容暂时无法读取，不会把网络问题当作依赖冲突。'],
  'client-profile-limit-exceeded': ['当前浏览器无法完成这次检查', '所需内容超过本地预览的固定资源上限。'],
  'resolution-incomplete': ['依赖检查还未完成', '这不表示无解，未完成结果不会进入当前预览。'],
  'closure-incomplete': ['内容闭包还未验证完成', '需要验证所有精确版本的发布文档后才能给出结论。'],
} as const satisfies Readonly<Record<
  LocalPreviewNoVerdictReason,
  readonly [string, string]
>>;

function validReferences(
  graph: LocalPreviewGraphViewModelV1,
  minimumConflict: LocalPreviewMinimumConflictSetV1,
): Readonly<{
  nodeIds: readonly string[];
  edgeIds: readonly string[];
  unresolvedRelationIds: readonly string[];
}> {
  const nodes = new Set(graph.nodes.map(({ nodeId }) => nodeId));
  const edges = new Set(graph.edges.map(({ edgeId }) => edgeId));
  const unresolved = new Set(graph.unresolvedRelations.map(({ relationId }) => relationId));
  return {
    nodeIds: uniqueSortedViewModelText(minimumConflict.nodeIds.filter((id) => nodes.has(id))),
    edgeIds: uniqueSortedViewModelText(minimumConflict.edgeIds.filter((id) => edges.has(id))),
    unresolvedRelationIds: uniqueSortedViewModelText(
      (minimumConflict.unresolvedRelationIds ?? []).filter((id) => unresolved.has(id)),
    ),
  };
}

function derivedConflictReferences(
  graph: LocalPreviewGraphViewModelV1,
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
  graph: LocalPreviewGraphViewModelV1,
  code:
    | 'DEPENDENCY_MISSING'
    | 'DEPENDENCY_RANGE_UNSATISFIED'
    | 'DEPENDENCY_CYCLE',
): ReturnType<typeof validReferences> {
  const cycleNodeIds = new Set(graph.nodes
    .filter(({ diagnosticCodes }) => diagnosticCodes.includes('DEPENDENCY_CYCLE'))
    .map(({ nodeId }) => nodeId));
  const nodeById = new Map(graph.nodes.map((node) => [node.nodeId, node] as const));
  const edges = graph.edges.filter((edge) => {
    if (edge.kind !== 'dependency') return false;
    if (code === 'DEPENDENCY_CYCLE') {
      return cycleNodeIds.has(edge.sourceNodeId)
        && cycleNodeIds.has(edge.targetNodeId)
        && edge.declarations.proposed.length > 0;
    }
    if (edge.satisfaction.proposed !== 'unsatisfied') return false;
    const targetActivity = nodeById.get(edge.targetNodeId)?.activity.proposed;
    return code === 'DEPENDENCY_MISSING'
      ? targetActivity !== 'active'
      : targetActivity === 'active';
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
  graph: LocalPreviewGraphViewModelV1,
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
): readonly [string, string] {
  if (state === 'conflict') {
    return ['发现需要处理的冲突', '图中只高亮当前已证明的最小冲突关系，不展示部分候选结果。'];
  }
  if (verdict.status === 'no-verdict') return noVerdictPresentation[verdict.reason];
  if (state === 'blocked') return ['预览需要处理', '存在会阻止完整方案的问题。'];
  if (state === 'warning') return ['预览可继续，但需要确认', '角色卡文件内可见范围未发现阻断问题，外部环境仍未完整验证。'];
  return ['预览检查已完成', '当前未发现需要处理的问题。'];
}

/** Creates a bounded overlay without inventing node ownership for global findings. */
export function createLocalPreviewDiagnosticOverlayViewModelV1(
  input: LocalPreviewDiagnosticOverlayInputV1,
): LocalPreviewDiagnosticOverlayViewModelV1 {
  assertLocalPreviewViewModelProfileV1(
    'diagnostics',
    new Set([
      ...input.verdict.diagnosticCodes,
      ...(input.minimumConflict?.diagnosticCodes ?? []),
    ]).size,
  );
  if (input.minimumConflict) {
    assertLocalPreviewViewModelProfileV1(
      'minimumConflictNodeIds',
      input.minimumConflict.nodeIds.length,
    );
    assertLocalPreviewViewModelProfileV1(
      'minimumConflictEdgeIds',
      input.minimumConflict.edgeIds.length,
    );
    assertLocalPreviewViewModelProfileV1(
      'minimumConflictUnresolvedRelationIds',
      input.minimumConflict.unresolvedRelationIds?.length ?? 0,
    );
  }
  const explicit = input.minimumConflict
    ? validReferences(input.graph, input.minimumConflict)
    : null;
  const explicitCodes = new Set(input.minimumConflict?.diagnosticCodes ?? []);
  const diagnosticCodes = uniqueSortedViewModelText([
    ...input.verdict.diagnosticCodes,
    ...(input.minimumConflict?.diagnosticCodes ?? []),
  ]) as readonly LocalPreviewVerdictDiagnosticCode[];
  const items = diagnosticCodes.map((code): LocalPreviewDiagnosticOverlayItemV1 => {
    const presentation = localPreviewDiagnosticPresentationV1[code];
    const references = referencesForCode(input.graph, code, explicitCodes, explicit);
    return {
      code,
      ...presentation,
      ...references,
      accessibleText: `${presentation.title}。${presentation.description}`,
    };
  }).sort((left, right) => (
    Number(right.severity === 'blocked') - Number(left.severity === 'blocked')
    || compareViewModelText(left.code, right.code)
  ));
  const derived = derivedConflictReferences(input.graph);
  const conflictReferences = explicit ?? derived;
  const hasConflict = conflictReferences.edgeIds.length > 0
    || (explicit !== null && explicitCodes.has('DEPENDENCY_CONFLICT'))
    || (explicit !== null && explicitCodes.has('DECLARED_CONFLICT'));
  const state = overlayState(input.verdict, hasConflict);
  const [title, description] = overlayCopy(input.verdict, state);
  const minimumConflict = hasConflict
    ? {
        explicit: explicit !== null,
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
    title,
    description,
    ariaLive: 'polite' as const,
    items,
    minimumConflict,
    highlightedNodeIds,
    highlightedEdgeIds,
    highlightedUnresolvedRelationIds,
    accessibleText: `${title}。${description}${items.length > 0 ? `共 ${items.length} 项诊断。` : ''}`,
  }) as LocalPreviewDiagnosticOverlayViewModelV1;
}
