import type { WikiHistoryProvision } from '@daoyuan/app-manifest/provisions';
import { pruneWikiHistory } from '@daoyuan/wiki-authoring/server/history';

import { withWorkshopDb } from '@/platform/database';

import { workshopWritableDatabaseEnvironment } from '../database/provision';

export const workshopWikiHistory = {
  async prune({ target, ...request }, context) {
    const environment = await workshopWritableDatabaseEnvironment(target, `db:wiki-history:${target}`, context);
    return withWorkshopDb((database) => pruneWikiHistory(database, request), environment);
  },
} satisfies WikiHistoryProvision;
