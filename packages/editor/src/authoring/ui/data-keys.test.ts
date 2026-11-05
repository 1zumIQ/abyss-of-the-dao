import { describe, expect, it } from 'vitest';

import { authoringDataInvalidations, authoringDataKeys } from './data-keys';

describe('Authoring SWR resource keys', () => {
  it('pins findings and revision projections to their immutable identity', () => {
    expect(authoringDataKeys.validationFindings('draft', 'run', 100)).toEqual([
      'workshop-data',
      'authoring',
      'validation-findings',
      'draft',
      'run',
      100,
    ]);
    expect(authoringDataKeys.draftDiff('draft', 7)).toEqual([
      'workshop-data',
      'authoring',
      'draft-diff',
      'draft',
      7,
    ]);
  });

  it('isolates each dashboard query page and invalidates only dashboard resources', () => {
    const firstQuery = {
      ownership: 'mine', query: '', type: 'all', stage: 'all', sort: 'updated', stat: 'all', offset: 0, limit: 40,
    } as const;
    const nextPage = { ...firstQuery, offset: 40 };
    const firstKey = authoringDataKeys.dashboardPage(firstQuery);
    const nextKey = authoringDataKeys.dashboardPage(nextPage);
    const othersKey = authoringDataKeys.dashboardPage({ ...firstQuery, ownership: 'others' });
    expect(firstKey).not.toEqual(nextKey);
    expect(firstKey).not.toEqual(othersKey);

    const [matchesDashboard] = authoringDataInvalidations.packageChanged();
    expect(matchesDashboard(firstKey)).toBe(true);
    expect(matchesDashboard(nextKey)).toBe(true);
    expect(matchesDashboard(othersKey)).toBe(true);
    expect(matchesDashboard(authoringDataKeys.dashboard())).toBe(true);
    expect(matchesDashboard(authoringDataKeys.validationRun('draft', 'run'))).toBe(false);
  });
});
