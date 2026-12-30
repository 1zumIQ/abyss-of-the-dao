import { projectWorkshopAuthoringDraftDiffTransport } from '@daoyuan/editor/authoring/domain';
import { describe, expect, it, vi } from 'vitest';

import {
  createBlankAuthoringDraft,
} from '@daoyuan/editor/domain/blank-draft';
import {
  createDraftEntry,
} from '@daoyuan/editor/domain/entry-mutations';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import { storedSubmissionContentDataSchema } from '@daoyuan/domain/submission/content';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import type { readReleaseDiffBaseline } from '@daoyuan/validation/server/release-baseline';
import type { CurrentDraftSource } from './current-draft-source';
import { readDraftDiff } from './draft-diff';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

const mocks = vi.hoisted(() => ({
  readCurrentDraftSource: vi.fn(),
  readBaseline: vi.fn(),
}));

vi.mock('./current-draft-source', async (importOriginal) => ({
  ...await importOriginal<typeof import('./current-draft-source')>(),
  readCurrentDraftSource: mocks.readCurrentDraftSource,
}));
vi.mock('@daoyuan/validation/server/release-baseline', () => ({
  readReleaseDiffBaseline: mocks.readBaseline,
}));

const transaction = {} as WorkshopDatabaseTransaction;

function arrange(
  persistence: Readonly<{ readCurrentDraftSource: () => Promise<CurrentDraftSource> }>,
  baseline: Readonly<{
    readBaseline: (...args: Parameters<typeof readReleaseDiffBaseline>) => Promise<
      Effect.Success<ReturnType<typeof readReleaseDiffBaseline>>
    >;
  }>,
): void {
  mocks.readCurrentDraftSource.mockReset().mockImplementation(() => portStep(persistence.readCurrentDraftSource));
  mocks.readBaseline.mockReset().mockImplementation((...args: Parameters<typeof readReleaseDiffBaseline>) => (
    portStep(() => baseline.readBaseline(...args))
  ));
}

const ids = Object.freeze({
  draft: '01890d57-02d8-7cc1-98a1-123456789ab1',
  package: '01890d57-02d8-7cc1-98a1-123456789ab2',
  owner: '01890d57-02d8-7cc1-98a1-123456789ab3',
  other: '01890d57-02d8-7cc1-98a1-123456789ab4',
  entry: 'entry_01890d57-02d8-7cc1-98a1-123456789ab5',
  variant: 'variant_01890d57-02d8-7cc1-98a1-123456789ab6',
});

function actor(
  profileId: string = ids.owner,
  roles: WorkshopActor['roles'] = [],
): WorkshopActor {
  return {
    profileId,
    publisherId: `pub_v1_${'a'.repeat(32)}`,
    status: 'active',
    roles,
  };
}

function source(overrides: Partial<CurrentDraftSource> = {}) {
  const created = createDraftEntry(
    createBlankAuthoringDraft('Snow'),
    { type: 'worldbook', label: 'Lore' },
    {
      entryId: () => ids.entry,
      regexId: () => ids.other,
    },
  ).draft;
  return {
    draftId: ids.draft,
    revision: 3,
    packageRecordId: ids.package,
    packageId: `mod:pub_v1_${'a'.repeat(32)}.snow`,
    packageType: 'mod' as const,
    ownerProfileId: ids.owner,
    baseReleaseId: null,
    draft: {
      ...created,
      summary: 'A test package',
      dependencies: { 'daoyuan.core': '^5.2.0' },
    },
    ...overrides,
  } satisfies CurrentDraftSource;
}

describe('Workshop authoring Draft diff', () => {
  it('pins an owner-authorized first-release diff to the current Draft revision', async () => {
    const readCurrentDraftSource = vi.fn(async () => source());
    const readBaseline = vi.fn(async () => null);
    arrange(
      { readCurrentDraftSource },
      { readBaseline },
    );

    const result = await readDraftDiff(transaction, actor(), ids.draft);

    expect(result).toMatchObject({
      draftId: ids.draft,
      revision: 3,
      baseReleaseId: null,
      diff: { isInitialRelease: true, baselinePackage: null },
    });
    expect(projectWorkshopAuthoringDraftDiffTransport(result!).entryLabels).toEqual({ [ids.entry]: 'Lore' });
    expect(readBaseline).not.toHaveBeenCalled();
  });

  it('compares saved content against the exact immutable release baseline', async () => {
    const initial = source();
    const baseReleaseId = '01890d57-02d8-7cc1-98a1-123456789ab7';
    const stylePath = 'assets/theme.css';
    const { version, displayName, ...content } = initial.draft;
    const baseline = storedSubmissionContentDataSchema.parse({
      ...content,
      package: {
        type: 'mod', id: initial.packageId, name: initial.packageId.slice(4),
        publisherId: actor().publisherId, version, displayName,
      },
      readme: '# Before\n',
      styles: { [stylePath]: '.snow { color: white; }\n' },
      ordering: { ...content.ordering, styleOrder: [stylePath] },
    });
    arrange(
      {
        readCurrentDraftSource: async () => source({
          baseReleaseId,
          draft: {
            ...initial.draft,
            version: '1.1.0',
            readme: '# After\n',
            styles: { [stylePath]: '.snow { color: blue; }\n' },
            ordering: baseline.ordering,
          },
        }),
      },
      {
        readBaseline: async (_transaction, address) => (
          address.packageRecordId === ids.package && address.baseReleaseId === baseReleaseId
            ? { content: baseline, storedContent: { envelope: {}, sha256: '' } } : null
        ),
      },
    );

    const result = await readDraftDiff(transaction, actor(), ids.draft);

    expect(result).toMatchObject({
      draftId: ids.draft,
      revision: 3,
      baseReleaseId,
      diff: {
        isInitialRelease: false,
        baselinePackage: { version },
        currentPackage: { version: '1.1.0' },
        entryChanges: [],
        readmeChange: {
          kind: 'changed',
          parts: expect.arrayContaining([
            expect.objectContaining({ kind: 'removed', value: '# Before\n' }),
            expect.objectContaining({ kind: 'added', value: '# After\n' }),
          ]),
        },
        styleChanges: [{
          kind: 'changed', path: stylePath,
          parts: expect.arrayContaining([
            expect.objectContaining({ kind: 'added', value: '.snow { color: blue; }\n' }),
          ]),
        }],
      },
    });
  });

  it('hides foreign MODs from ordinary users and allows administrator diff reads', async () => {
    const readCurrentDraftSource = vi.fn(async () => source());
    arrange(
      { readCurrentDraftSource },
      { readBaseline: vi.fn(async () => null) },
    );

    await expect(readDraftDiff(transaction, actor(ids.other), ids.draft)).resolves.toBeNull();
    await expect(readDraftDiff(transaction, actor(ids.other, ['admin']), ids.draft))
      .resolves.toMatchObject({ draftId: ids.draft, revision: 3 });
  });

  it('allows a current admin to read a DLC Draft', async () => {
    const readCurrentDraftSource = vi.fn(async () => source({
      packageId: 'dlc:daoyuan.snow',
      packageType: 'dlc',
      ownerProfileId: null,
    }));
    arrange(
      { readCurrentDraftSource },
      { readBaseline: vi.fn(async () => null) },
    );

    await expect(readDraftDiff(transaction, actor(ids.other), ids.draft))
      .resolves.toBeNull();
    await expect(readDraftDiff(transaction, actor(ids.other, ['admin']), ids.draft))
      .resolves.toMatchObject({ draftId: ids.draft, revision: 3 });
  });

  it('classifies incomplete current data separately from missing immutable baseline data', async () => {
    arrange(
      {
        readCurrentDraftSource: async () => source({
          draft: { ...source().draft, summary: '' },
        }),
      },
      { readBaseline: vi.fn(async () => null) },
    );
    await expect(readDraftDiff(transaction, actor(), ids.draft)).rejects.toMatchObject({
      code: 'DRAFT_DIFF_CURRENT_INVALID',
    });

    const baseReleaseId = '01890d57-02d8-7cc1-98a1-123456789ab7';
    arrange(
      { readCurrentDraftSource: async () => source({ baseReleaseId }) },
      { readBaseline: vi.fn(async () => null) },
    );
    await expect(readDraftDiff(transaction, actor(), ids.draft)).rejects.toMatchObject({
      code: 'DRAFT_DIFF_BASELINE_INVALID',
    });
  });
});
