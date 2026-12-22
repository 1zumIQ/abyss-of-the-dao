import type { AuthoringDraftRelationsValue } from '@daoyuan/domain/mod-content/draft';
import {
  cardsAdmittedBy,
  DAOYUAN_CORE_ID,
  isHistoricalCardComponentId,
  relationAcrossCards,
} from '@daoyuan/domain/resolution/historical-relations';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';

export type RelationKind = keyof AuthoringDraftRelationsValue;

/** The official DLC that carries the Workshop character-pool Regex edits. */
export const CHARACTER_POOL_DLC_ID = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId;

/** The list a target is already declared in, if any: a target is a dependency or a conflict, never both. */
export function declaredRelationKind(value: AuthoringDraftRelationsValue, targetId: string): RelationKind | null {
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
 * What a retired component relation means on the cards the Draft supports,
 * as Preview and the Registry read the published release on each card.
 * `replace` names the one target that states the same constraint on every
 * one of those cards, with the original range. `already-declared` names
 * that target when the Draft declares it already, with its own range.
 * `review` lists what the relation means where no single relation states
 * the same: the author decides, since a rewrite would change or drop a
 * constraint. An empty list is a conflict with a component none of those
 * cards carries, which rules each of them out.
 */
export type RetiredComponentRelationFix =
  | Readonly<{ kind: 'replace'; targetId: string }>
  | Readonly<{ kind: 'remove'; reason: 'already-declared'; targetId: string }>
  | Readonly<{ kind: 'review'; targetIds: readonly string[] }>;

export function retiredComponentRelationFix(
  value: AuthoringDraftRelationsValue,
  kind: RelationKind,
  componentId: string,
): RetiredComponentRelationFix {
  const range = value[kind][componentId] ?? '*';
  const { targetId, targetIds } = relationAcrossCards(
    kind === 'dependencies' ? 'dependency' : 'conflict', componentId, range, cardsAdmittedBy(value.dependencies[DAOYUAN_CORE_ID]),
  );
  if (targetId === null) return { kind: 'review', targetIds };
  // An existing declaration of the replacement keeps its own range; the
  // author decides whether it still states what the component meant.
  return declaredRelationKind(value, targetId) !== null
    ? { kind: 'remove', reason: 'already-declared', targetId }
    : { kind: 'replace', targetId };
}

/** The relations after replacing one retired component relation, when it has an equivalent target. */
export function applyRetiredComponentRelationFix(
  value: AuthoringDraftRelationsValue,
  kind: RelationKind,
  componentId: string,
): AuthoringDraftRelationsValue {
  const fix = retiredComponentRelationFix(value, kind, componentId);
  const range = value[kind][componentId];
  if (fix.kind !== 'replace' || range === undefined) return value;
  const next = { ...value[kind] };
  delete next[componentId];
  next[fix.targetId] = range;
  return { ...value, [kind]: next };
}
