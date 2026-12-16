import { describe, expect, it } from 'vitest';

import { DEFAULT_AUTHORING_DASHBOARD_QUERY } from '@daoyuan/editor/authoring/domain/dashboard-page';

import { activeDashboardFilterCount, updateDashboardQuery } from './query-update';

const query = { ...DEFAULT_AUTHORING_DASHBOARD_QUERY, offset: 40 };

describe('updateDashboardQuery', () => {
  it.each([
    ['a stat clears a contradicting type', { type: 'mod' }, { stat: 'dlc' }, { stat: 'dlc', type: 'all' }],
    ['a stat clears a contradicting stage', { stage: 'awaiting_review' }, { stat: 'drafts' }, { stat: 'drafts', stage: 'all' }],
    ['a type clears a contradicting stat', { stat: 'owned' }, { type: 'dlc' }, { stat: 'all', type: 'dlc' }],
    ['a stage clears a contradicting stat', { stat: 'review' }, { stage: 'draft' }, { stat: 'all', stage: 'draft' }],
  ] as const)('%s', (_name, current, update, expected) => {
    expect(updateDashboardQuery({ ...query, ...current }, update)).toEqual({ ...query, ...current, ...expected, offset: 0 });
  });

  it.each([
    ['Drafting keeps the validating stage', { stage: 'validating' }, { stat: 'drafts' }],
    ['Published keeps any stage and type', { stage: 'draft', type: 'dlc' }, { stat: 'published' }],
    ['a matching type keeps its stat', { stat: 'owned' }, { type: 'mod' }],
  ] as const)('%s', (_name, current, update) => {
    expect(updateDashboardQuery({ ...query, ...current }, update)).toEqual({ ...query, ...current, ...update, offset: 0 });
  });
});

describe('activeDashboardFilterCount', () => {
  it('counts the overview stat with the menu filters', () => {
    expect(activeDashboardFilterCount({ ...query, stat: 'published', stage: 'draft' })).toBe(2);
  });
});
