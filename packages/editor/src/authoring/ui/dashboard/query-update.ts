import type { WorkshopAuthoringDashboardQueryV1 } from '@daoyuan/editor/authoring/domain/dashboard-page';

type Query = WorkshopAuthoringDashboardQueryV1;

// What each overview stat already selects, matching the server's filter semantics.
const STAT_TYPES: Partial<Record<Query['stat'], Query['type']>> = { owned: 'mod', dlc: 'dlc' };
const STAT_STAGES: Partial<Record<Query['stat'], readonly Query['stage'][]>> = {
  drafts: ['draft', 'validating'],
  review: ['awaiting_review'],
};

/**
 * Applies a filter change from the overview, the menu or the search, returning to the first page. A
 * stat and a menu filter that can never match together (MOD with DLC, Drafting with In review) do not
 * stay together: the new choice clears the selection it contradicts and keeps compatible ones.
 */
export function updateDashboardQuery(query: Query, update: Partial<Query>): Query {
  const next = { ...query, ...update, offset: 0 };
  const statType = STAT_TYPES[next.stat];
  const statStages = STAT_STAGES[next.stat];
  const typeConflict = statType !== undefined && next.type !== 'all' && next.type !== statType;
  const stageConflict = statStages !== undefined && next.stage !== 'all' && !statStages.includes(next.stage);
  if (!typeConflict && !stageConflict) return next;
  if (update.stat === undefined) return { ...next, stat: 'all' };
  return {
    ...next,
    type: typeConflict ? 'all' : next.type,
    stage: stageConflict ? 'all' : next.stage,
  };
}

/** The selections the menu badge counts and Reset clears: the overview stat and the menu filters. */
export function activeDashboardFilterCount(query: Query): number {
  return Number(query.stat !== 'all') + Number(query.type !== 'all') + Number(query.stage !== 'all');
}

export const CLEARED_DASHBOARD_FILTERS = Object.freeze({ stat: 'all', type: 'all', stage: 'all' } as const);
