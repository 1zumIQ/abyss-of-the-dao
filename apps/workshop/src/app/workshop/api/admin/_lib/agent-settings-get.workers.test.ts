import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GET as wikiGet } from '../wiki/agent-settings/route';
import { GET as scriptReviewGet } from '../script-review/agent-settings/route';

const { readActor, readWiki, readReview } = vi.hoisted(() => ({
  readActor: vi.fn(), readWiki: vi.fn(), readReview: vi.fn(),
}));
vi.mock('@/app/workshop/_lib/read-only-request-identity', () => ({
  workshopReadOnlyRequestIdentity: { readActor },
}));
vi.mock('#workshop/provider/wiki-agent-settings', () => ({ readWorkshopWikiAgentSettingsView: readWiki }));
vi.mock('#workshop/provider/script-review-settings', () => ({ readWorkshopScriptReviewAgentSettingsView: readReview }));

const profileId = '018f0000-0000-7000-8000-000000000001';
const token = Buffer.alloc(32, 1).toString('base64url');
const headers = { Authorization: `Bearer ${token}` };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
  vi.stubEnv('DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID', profileId);
  vi.stubEnv('DAOYUAN_WORKSHOP_OPERATOR_TOKEN', token);
});
afterEach(() => { vi.unstubAllEnvs(); });

describe.each([
  { task: 'wiki', get: wikiGet, read: readWiki, role: 'moderator', deniedRoles: [], version: 1, prefix: 'WIKI' },
  { task: 'script-review', get: scriptReviewGet, read: readReview, role: 'admin', deniedRoles: ['moderator'], version: 2, prefix: 'SCRIPT_REVIEW' },
])('$task Agent settings GET', ({ task, get, read, role, deniedRoles, version, prefix }) => {
  const url = `https://daoyuan.example/workshop/api/admin/${task}/agent-settings`;

  it('serves its authorized settings view with private no-store headers', async () => {
    const view = {
      status: 'configured',
      provider: { id: 'direct', access: 'anthropic', baseUrl: null, apiKeySecret: `${prefix}_AGENT_KEY_DIRECT`, keyConfigured: true, gateway: null },
      model: 'writer', modelId: 'anthropic:direct/writer@default', effort: null, maxSteps: 80,
      promptTimeoutMinutes: 25, sdkRevision: 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8',
    };
    readActor.mockResolvedValue({ profileId, status: 'active', roles: [role] });
    read.mockResolvedValue(view);
    const response = await get(new Request(`${url}?&`, { headers }));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    await expect(response.json()).resolves.toEqual({ schemaVersion: version, data: view });
  });

  it('checks its capability before reading settings', async () => {
    readActor.mockResolvedValue({ profileId, status: 'active', roles: deniedRoles });
    expect((await get(new Request(url, { headers }))).status).toBe(403);
    expect(read).not.toHaveBeenCalled();
  });
});

it('refuses writes and query parameters', async () => {
  const url = 'https://daoyuan.example/workshop/api/admin/script-review/agent-settings';
  expect((await scriptReviewGet(new Request(url, { method: 'PUT', body: '{}' }))).status).toBe(400);
  expect((await scriptReviewGet(new Request(`${url}?reveal=keys`))).status).toBe(400);
  expect(readReview).not.toHaveBeenCalled();
});

it('hides settings while the Workshop is disabled', async () => {
  vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'false');
  const response = await wikiGet(new Request('https://daoyuan.example/workshop/api/admin/wiki/agent-settings'));
  expect(response.status).toBe(404);
  expect(readWiki).not.toHaveBeenCalled();
});
