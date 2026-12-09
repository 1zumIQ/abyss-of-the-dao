import { afterEach, describe, expect, it } from 'vitest';
import { REGISTRY_CONSUMER_CACHE_REFRESH_HEADER } from '@daoyuan/registry/domain/consumer-cache-invalidation';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

import { refreshWorkshopConsumerPages } from './maintenance-request';

const environment = {
  DAOYUAN_ENVIRONMENT: 'production',
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  CRON_SECRET: 'cHJvZHVjdGlvbi1pbnRlcm5hbC1jcm9uLXNlY3JldA',
};
const target = {
  kind: 'requests' as const,
  requestIds: ['01a17966-175a-723b-a7a4-45951df351da'],
};

/** What one dispatch does: answer with a status, answer through a redirect, or throw. */
type Outcome = 204 | 200 | 400 | 404 | 500 | 'redirected-204' | 'throws';
const OUTCOMES: readonly Outcome[] = [204, 200, 400, 404, 500, 'redirected-204', 'throws'];

function respond(outcome: Outcome): Response {
  if (outcome === 'throws') throw new Error('dispatch failed');
  if (outcome === 'redirected-204') {
    const response = new Response(null, { status: 204 });
    Object.defineProperty(response, 'redirected', { value: true });
    return response;
  }
  return new Response(null, { status: outcome });
}

describe('consumer cache refresh requests', () => {
  afterEach(() => installWorkshopFailureReporter(() => undefined));

  it('for every pair of dispatch outcomes, with and without a scope, falls back to one full refresh only after the scope is refused as undecodable', async () => {
    installWorkshopFailureReporter(() => undefined);
    for (const scoped of [false, true]) {
      for (const first of OUTCOMES) {
        for (const second of OUTCOMES) {
          const scopes: (string | null)[] = [];
          const outcomes = [first, second];
          const dispatch = async (request: Request) => {
            scopes.push(request.headers.get(REGISTRY_CONSUMER_CACHE_REFRESH_HEADER));
            return respond(outcomes[scopes.length - 1]!);
          };

          const settled = await refreshWorkshopConsumerPages(dispatch, environment, scoped ? target : undefined)
            .then(() => 'resolved', () => 'rejected');

          // The model: a scoped 400 is the only failure that earns a second, unscoped request.
          const fallsBack = scoped && first === 400;
          const accepted = fallsBack ? second === 204 : first === 204;
          const label = `scoped=${scoped} first=${first} second=${second}`;
          expect(settled, label).toBe(accepted ? 'resolved' : 'rejected');
          expect(scopes.length, label).toBe(fallsBack ? 2 : 1);
          expect(scopes[0] !== null, label).toBe(scoped);
          if (fallsBack) expect(scopes[1], label).toBeNull();
        }
      }
    }
  });
});
