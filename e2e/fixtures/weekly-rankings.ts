import type { Page } from '@playwright/test';
import { getBeijingPeriods } from '@daoyuan/applause/domain';
import { applauseWeeklyResponseCodec } from '@daoyuan/applause/protocol';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/content/character/registry';

export async function serveEmptyWeeklyRankings(page: Page) {
  await page.route('**/api/v1/characters/applause/rankings/weekly', (route) => {
    const now = new Date();
    return route.fulfill({ json: applauseWeeklyResponseCodec.encode({
      asOf: now.toISOString(),
      timezone: 'Asia/Shanghai',
      periods: { week: getBeijingPeriods(now).week },
      characters: ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => ({ characterId, week: 0 })),
    }) });
  });
}
