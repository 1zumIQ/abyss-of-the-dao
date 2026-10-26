import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES,
  assertWorkshopBrowserJsonSize,
} from '@daoyuan/workshop-client/server/browser-json';

import {
  loadAuthoringDashboardInitialState,
} from '../../../../_lib/authoring-dashboard-page';
import AuthoringDashboardPage from './page';

vi.mock('../../../../_lib/authoring-dashboard-page', () => ({
  loadAuthoringDashboardInitialState: vi.fn(),
}));

describe('Workshop authoring Dashboard RSC prop budget', () => {
  beforeEach(() => {
    vi.mocked(loadAuthoringDashboardInitialState).mockReset();
  });

  it('rejects composed Client Component props that exceed the browser budget', async () => {
    const individuallySafeText = 'x'.repeat(
      Math.floor(MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES * 0.6),
    );
    const first = { text: individuallySafeText };
    const second = { text: individuallySafeText };
    expect(assertWorkshopBrowserJsonSize(first)).toBe(first);
    expect(assertWorkshopBrowserJsonSize(second)).toBe(second);
    vi.mocked(loadAuthoringDashboardInitialState).mockResolvedValue({
      kind: 'ready',
      sessionKey: 'session-key',
      dashboard: { first, second },
    } as never);

    await expect(AuthoringDashboardPage()).rejects.toThrow(
      'The Workshop browser JSON response exceeds its safe byte budget',
    );
  });
});
