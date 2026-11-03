import { describe, expect, it, vi } from 'vitest';

import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';

import { createWorkshopScriptReviewAdminHttpHandlers } from './handlers';

const environment = { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' };
const url = 'https://daoyuan.example/workshop/api/admin/script-review/agent-settings';
const view = {
  status: 'configured' as const,
  provider: {
    id: 'anthropic',
    access: 'anthropic' as const,
    baseUrl: null,
    apiKeySecret: 'SCRIPT_REVIEW_AGENT_KEY_ANTHROPIC',
    keyConfigured: true,
    gateway: null,
  },
  model: 'claude-opus-5-5',
  modelId: 'anthropic:anthropic/claude-opus-5-5@high',
  effort: 'high',
  maxSteps: 120,
  promptTimeoutMinutes: 10,
  sdkRevision: 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8',
};

function handlers(overrides: Partial<Parameters<typeof createWorkshopScriptReviewAdminHttpHandlers>[0]> = {}) {
  return createWorkshopScriptReviewAdminHttpHandlers({
    environment,
    requireAccess: vi.fn(async () => undefined),
    readView: vi.fn(async () => view),
    ...overrides,
  });
}

describe('Script Review Agent settings administration GET', () => {
  it('returns the typed view with private no-store headers', async () => {
    const response = await handlers().getAgentSettings(new Request(url));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    await expect(response.json()).resolves.toEqual({ schemaVersion: 1, data: view });
  });

  it('checks access before reading the settings', async () => {
    const readView = vi.fn(async () => view);
    const forbidden = handlers({
      requireAccess: vi.fn(async () => {
        throw new WorkshopIdentityError('FORBIDDEN', 'Script Review administration permission is required');
      }),
      readView,
    });
    const response = await forbidden.getAgentSettings(new Request(url));
    expect(response.status).toBe(403);
    expect(readView).not.toHaveBeenCalled();
  });

  it('offers no write and refuses queries', async () => {
    const readView = vi.fn(async () => view);
    const strict = handlers({ readView });
    expect((await strict.getAgentSettings(new Request(url, { method: 'PUT', body: '{}' }))).status).toBe(400);
    expect((await strict.getAgentSettings(new Request(`${url}?reveal=keys`))).status).toBe(400);
    expect(readView).not.toHaveBeenCalled();
  });

  it('is absent while the Workshop zone is disabled', async () => {
    const response = await handlers({ environment: {} }).getAgentSettings(new Request(url));
    expect(response.status).toBe(404);
  });
});
