import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const operations = vi.hoisted(() => ({
  read: vi.fn<typeof import('@daoyuan/editor/authoring/server/editor-query').readAuthoringEditorPageBundle>(),
}));

vi.mock('@daoyuan/editor/authoring/server/editor-query', () => ({ readAuthoringEditorPageBundle: operations.read }));
vi.mock('@/app/workshop/_lib/private-page-request', async (original) => ({
  ...await original<typeof import('@/app/workshop/_lib/private-page-request')>(),
  workshopPageRequestIdentity: {
    withReadOnlyActor: async (_request: unknown, callback: (actor: unknown, transaction: unknown) => unknown) => ({
      result: await callback({}, {}),
    }),
  },
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));

import DraftEntriesPage from './page';

const draftId = '01890d57-02d8-7cc1-98a1-123456789a01';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a02';

beforeEach(() => {
  vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
  operations.read.mockResolvedValue({ section: 'entries', authoringMode: 'single_character', redirectSection: 'basic' } as never);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('Draft entries page', () => {
  it('keeps a validation entry link in the character editor', async () => {
    await expect(DraftEntriesPage({
      params: Promise.resolve({ draftId }),
      searchParams: Promise.resolve({ entry: entryId, focus: '/content/worldbook/content', line: '2', column: '1' }),
    })).rejects.toMatchObject({
      digest: `NEXT_REDIRECT;replace;/workshop/drafts/${draftId}/basic?entry=${entryId}&focus=%2Fcontent%2Fworldbook%2Fcontent&line=2&column=1;307;`,
    });
  });
});
