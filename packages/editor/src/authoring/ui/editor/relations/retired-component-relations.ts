import {
  isHistoricalCardComponentId,
  interpretReleaseDependencyTargetId,
} from '@daoyuan/domain/resolution/historical-relations';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';

type RelationsValue = Readonly<{
  dependencies: Readonly<Record<string, string>>;
  conflicts: Readonly<Record<string, string>>;
}>;
type RelationKind = keyof RelationsValue;

/** The official DLC that carries the Workshop character-pool Regex edits. */
export const CHARACTER_POOL_DLC_ID = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId;

/** The list a target is already declared in, if any: a target is a dependency or a conflict, never both. */
export function declaredRelationKind(value: RelationsValue, targetId: string): RelationKind | null {
  if (Object.hasOwn(value.dependencies, targetId)) return 'dependencies';
  if (Object.hasOwn(value.conflicts, targetId)) return 'conflicts';
  return null;
}

/**
 * Whether a saved relation names a card component. Only `daoyuan.core` and
 * packages are relation targets now; a Draft written earlier may still name
 * a component, which the editor shows as no longer valid.
 */
export function isRetiredComponentRelation(targetId: string): boolean {
  return isHistoricalCardComponentId(targetId);
}

/**
 * What replaces a retired component relation in one step, as historical
 * releases are read: a dependency on the Workshop character-injection
 * component becomes the character-pool DLC, every other component
 * dependency becomes `daoyuan.core`, both with the original range. A
 * component conflict has no replacement: it is removed.
 */
export type RetiredComponentRelationFix =
  | Readonly<{ kind: 'replace'; targetId: string }>
  | Readonly<{ kind: 'remove'; reason: 'conflict' | 'already-declared'; targetId: string | null }>;

export function retiredComponentRelationFix(
  value: RelationsValue,
  kind: RelationKind,
  componentId: string,
): RetiredComponentRelationFix {
  if (kind === 'conflicts') return { kind: 'remove', reason: 'conflict', targetId: null };
  const targetId = interpretReleaseDependencyTargetId(componentId);
  // An existing declaration of the replacement keeps its own range; the
  // author decides whether it still states what the component meant.
  return declaredRelationKind(value, targetId) !== null
    ? { kind: 'remove', reason: 'already-declared', targetId }
    : { kind: 'replace', targetId };
}

/** The relations after applying the one-step fix of one retired component relation. */
export function applyRetiredComponentRelationFix(
  value: RelationsValue,
  kind: RelationKind,
  componentId: string,
): RelationsValue {
  const fix = retiredComponentRelationFix(value, kind, componentId);
  const range = value[kind][componentId];
  const next = { ...value[kind] };
  delete next[componentId];
  if (fix.kind === 'replace' && range !== undefined) next[fix.targetId] = range;
  return { ...value, [kind]: next };
}
