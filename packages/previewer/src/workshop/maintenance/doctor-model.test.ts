import type {
  WorkshopTavernInstallationInspectionV1,
  WorkshopTavernInstallationRecordV1,
} from '@daoyuan/domain/tavern';
import { describe, expect, it } from 'vitest';

import { buildWorkshopDoctorModel } from './doctor-model';
import { buildWorkshopMigrationSources } from './migration-model';

function record(
  handle: string,
  overrides: Partial<WorkshopTavernInstallationRecordV1> = {},
): WorkshopTavernInstallationRecordV1 {
  return {
    handle,
    worldbookName: `DaoYuan Workshop · ${handle}`,
    nameTruncated: false,
    status: 'bound',
    reasons: [],
    owner: { relation: 'current', displayName: 'Alice', linkedByCurrentCard: true, linkingCardCount: 1 },
    installation: {
      revision: 1,
      packages: [
        { packageId: 'mod:pub.one', displayName: 'One', version: '1.0.0', installationOwnership: 'manual' },
        { packageId: 'mod:pub.dep', displayName: 'Dependency', version: '2.0.0', installationOwnership: 'automatic' },
      ],
    },
    actions: [],
    ...overrides,
  };
}

function inspection(
  records: WorkshopTavernInstallationRecordV1[],
  managedHandle: string | null = null,
): WorkshopTavernInstallationInspectionV1 {
  return {
    inspectionId: 'inspection_0123456789',
    coverage: { worldbooksComplete: true, omittedWorldbookCount: 0, characterLinks: 'all-cards' },
    currentCard: { displayName: 'Alice', managedHandle, ownershipBlocked: false },
    records,
    omittedRecordCount: 0,
  };
}

const dangling = record('dangling_0123', {
  status: 'dangling',
  reasons: ['worldbook-missing'],
  installation: null,
  actions: ['unbind'],
});

const otherCard = record('other_012345', {
  owner: { relation: 'other', displayName: 'Bob', linkedByCurrentCard: false, linkingCardCount: 1 },
  actions: [],
});

describe('Workshop doctor model', () => {
  it('reports a card with one bound installation as healthy', () => {
    const model = buildWorkshopDoctorModel(inspection([record('bound_012345'), otherCard], 'bound_012345'));
    expect(model.healthy).toBe(true);
    expect(model.problemCount).toBe(0);
    expect(model.options).toEqual([]);
  });

  it('withholds the healthy verdict while an unlinked candidate is unreadable', () => {
    // Mirrors the unreadable-candidate host in tavern-runtime's maintenance.test.ts.
    const bound = record('bound_012345', { actions: ['delete'] });
    const unreadable = record('unread_01234', {
      status: 'unreadable',
      reasons: ['worldbook-unreadable'],
      owner: { relation: 'unknown', displayName: null, linkedByCurrentCard: false, linkingCardCount: 0 },
      installation: null,
      diagnostic: {
        stage: 'ownership-scan', field: 'worldbook-control-entry', reason: 'host-http-error', providerStatus: 500,
      },
      actions: [],
    });
    const model = buildWorkshopDoctorModel({
      ...inspection([bound, unreadable], 'bound_012345'),
      coverage: { worldbooksComplete: false, omittedWorldbookCount: 0, characterLinks: 'all-cards' },
    });
    expect(model.healthy).toBe(false);
    expect(model.unchecked).toEqual([unreadable]);
    expect(model.problemCount).toBe(0);
    // The readable installation keeps its result, and nothing repairs the unread book.
    expect(model.claimants).toEqual([bound]);
    expect(model.options).toEqual([]);
    expect(model.deletable).toEqual([{ record: bound, repairs: [{ op: 'delete', handle: bound.handle }] }]);
  });

  it('removes every stray link in one set', () => {
    const invalid = record('invalid_0123', {
      status: 'invalid',
      reasons: ['invalid-binding'],
      owner: { relation: 'none', displayName: null, linkedByCurrentCard: true, linkingCardCount: 1 },
      actions: ['unbind', 'delete'],
    });
    const model = buildWorkshopDoctorModel(inspection([dangling, invalid]));
    expect(model.healthy).toBe(false);
    expect(model.problemCount).toBe(2);
    expect(model.options).toEqual([{
      kind: 'remove-links',
      keep: null,
      repairs: [{ op: 'unbind', handle: 'dangling_0123' }, { op: 'unbind', handle: 'invalid_0123' }],
    }]);
  });

  it('reconnects an orphan together with the stray links the card still has', () => {
    const orphan = record('orphan_01234', {
      status: 'orphan',
      reasons: ['unbound'],
      owner: { relation: 'current', displayName: 'Alice', linkedByCurrentCard: false, linkingCardCount: 0 },
      actions: ['bind', 'detach', 'delete'],
    });
    const model = buildWorkshopDoctorModel(inspection([orphan, dangling]));
    expect(model.options).toEqual([{
      kind: 'reconnect',
      keep: orphan,
      repairs: [{ op: 'bind', handle: 'orphan_01234' }, { op: 'unbind', handle: 'dangling_0123' }],
    }]);
  });

  it('builds one complete set per kept candidate, releasing the others', () => {
    const linked = record('linked_01234', {
      status: 'ambiguous',
      reasons: ['multiple-candidates'],
      actions: ['detach'],
    });
    const unlinked = record('unlinked_012', {
      status: 'ambiguous',
      reasons: ['unbound', 'multiple-candidates'],
      owner: { relation: 'current', displayName: 'Alice', linkedByCurrentCard: false, linkingCardCount: 0 },
      actions: ['bind', 'detach', 'delete'],
    });
    const model = buildWorkshopDoctorModel(inspection([linked, unlinked, dangling]));

    expect(model.options.map(({ kind, keep, repairs }) => ({ kind, keep: keep?.handle, repairs }))).toEqual([
      {
        kind: 'keep',
        keep: 'linked_01234',
        repairs: [{ op: 'detach', handle: 'unlinked_012' }, { op: 'unbind', handle: 'dangling_0123' }],
      },
      {
        kind: 'keep',
        keep: 'unlinked_012',
        repairs: [
          { op: 'detach', handle: 'linked_01234' },
          { op: 'bind', handle: 'unlinked_012' },
          { op: 'unbind', handle: 'dangling_0123' },
        ],
      },
    ]);
  });

  it('marks a choice unavailable when another candidate cannot be released', () => {
    const primary = record('primary_0123', {
      status: 'ambiguous',
      reasons: ['multiple-candidates', 'primary-link'],
      actions: [],
    });
    const other = record('second_01234', {
      status: 'ambiguous',
      reasons: ['multiple-candidates'],
      actions: ['detach'],
    });
    const model = buildWorkshopDoctorModel(inspection([primary, other]));
    expect(model.unrepairable).toEqual([primary]);
    expect(model.options.find(({ keep }) => keep?.handle === 'second_01234')?.repairs).toBeNull();
    expect(model.options.find(({ keep }) => keep?.handle === 'primary_0123')?.repairs)
      .toEqual([{ op: 'detach', handle: 'second_01234' }]);
  });

  it('deletes an unlinked book alone and completes the card around a linked one', () => {
    const orphan = record('orphan_01234', {
      status: 'orphan',
      owner: { relation: 'current', displayName: 'Alice', linkedByCurrentCard: false, linkingCardCount: 0 },
      actions: ['bind', 'detach', 'delete'],
    });
    const linkedInvalid = record('invalid_0123', {
      status: 'invalid',
      owner: { relation: 'none', displayName: null, linkedByCurrentCard: true, linkingCardCount: 1 },
      actions: ['unbind', 'delete'],
    });
    const model = buildWorkshopDoctorModel(inspection([orphan, linkedInvalid, dangling]));
    expect(model.deletable).toEqual([
      { record: orphan, repairs: [{ op: 'delete', handle: 'orphan_01234' }] },
      { record: linkedInvalid, repairs: [
        { op: 'delete', handle: 'invalid_0123' },
        { op: 'bind', handle: 'orphan_01234' },
        { op: 'unbind', handle: 'dangling_0123' },
      ] },
    ]);
  });

  it('asks for a choice before deleting a linked book while several candidates remain', () => {
    const candidates = ['first_012345', 'second_01234'].map((handle) => record(handle, {
      status: 'ambiguous',
      reasons: ['multiple-candidates'],
      owner: { relation: 'current', displayName: 'Alice', linkedByCurrentCard: false, linkingCardCount: 0 },
      actions: ['bind', 'detach', 'delete'],
    }));
    const linkedInvalid = record('invalid_0123', {
      status: 'invalid',
      owner: { relation: 'none', displayName: null, linkedByCurrentCard: true, linkingCardCount: 1 },
      actions: ['unbind', 'delete'],
    });
    const model = buildWorkshopDoctorModel(inspection([...candidates, linkedInvalid]));
    expect(model.deletable.find(({ record }) => record === linkedInvalid)?.repairs).toBeNull();
    expect(model.deletable[0]?.repairs).toEqual([{ op: 'delete', handle: 'first_012345' }]);
  });
});

type Mirrored = Readonly<{
  status: WorkshopTavernInstallationRecordV1['status'];
  reasons: WorkshopTavernInstallationRecordV1['reasons'];
  relation: WorkshopTavernInstallationRecordV1['owner']['relation'];
  linkedByCurrentCard: boolean;
  actions: WorkshopTavernInstallationRecordV1['actions'];
}>;

/**
 * Mirrors the host's doctor scenarios in tavern-runtime
 * controller/maintenance/maintenance.test.ts: the host offers exactly these
 * records, and accepts exactly these sets at prepare and leaves the card
 * healthy. Change both sides together.
 */
const hostScenarios: readonly Readonly<{
  name: string;
  records: Readonly<Record<string, Mirrored>>;
  sets: readonly (readonly Readonly<{ op: string; handle: string }>[])[];
}>[] = [
  {
    name: 'a damaged unlinked claim beside a bound installation and a dangling link',
    records: {
      a: { status: 'bound', reasons: [], relation: 'current', linkedByCurrentCard: true, actions: ['delete'] },
      d: {
        status: 'invalid',
        reasons: ['ledger-count'],
        relation: 'current',
        linkedByCurrentCard: false,
        actions: ['detach', 'delete'],
      },
      gone: {
        status: 'dangling',
        reasons: ['worldbook-missing'],
        relation: 'current',
        linkedByCurrentCard: true,
        actions: ['unbind'],
      },
    },
    sets: [[{ op: 'detach', handle: 'd' }, { op: 'unbind', handle: 'gone' }]],
  },
  {
    name: 'a damaged claim the card links',
    records: {
      d: {
        status: 'invalid',
        reasons: ['installation-mismatch'],
        relation: 'current',
        linkedByCurrentCard: true,
        actions: ['detach', 'delete'],
      },
    },
    sets: [[{ op: 'detach', handle: 'd' }]],
  },
  {
    name: 'an installation another card also links',
    records: {
      a: {
        status: 'ambiguous',
        reasons: ['character-mismatch'],
        relation: 'current',
        linkedByCurrentCard: true,
        actions: ['detach'],
      },
    },
    sets: [],
  },
  {
    name: 'an unlinked claimant another card links',
    records: {
      a: {
        status: 'ambiguous',
        reasons: ['character-mismatch'],
        relation: 'current',
        linkedByCurrentCard: false,
        actions: ['bind', 'detach'],
      },
    },
    sets: [[{ op: 'bind', handle: 'a' }]],
  },
  {
    name: 'a second claimant another card links',
    records: {
      a: {
        status: 'ambiguous',
        reasons: ['multiple-candidates'],
        relation: 'current',
        linkedByCurrentCard: true,
        actions: ['detach', 'delete'],
      },
      c: {
        status: 'ambiguous',
        reasons: ['character-mismatch', 'multiple-candidates'],
        relation: 'current',
        linkedByCurrentCard: false,
        actions: ['bind', 'detach'],
      },
    },
    sets: [
      [{ op: 'detach', handle: 'c' }],
      [{ op: 'detach', handle: 'a' }, { op: 'bind', handle: 'c' }],
    ],
  },
];

describe('Workshop doctor model against the host postcondition', () => {
  it.each(hostScenarios)('offers only host-accepted sets for $name', ({ records, sets }) => {
    const model = buildWorkshopDoctorModel(inspection(Object.entries(records).map(([handle, mirrored]) => record(handle, {
      status: mirrored.status,
      reasons: [...mirrored.reasons],
      owner: {
        relation: mirrored.relation,
        displayName: mirrored.relation === 'current' ? 'Alice' : null,
        linkedByCurrentCard: mirrored.linkedByCurrentCard,
        linkingCardCount: mirrored.linkedByCurrentCard ? 1 : 0,
      },
      actions: [...mirrored.actions],
    }))));
    expect(model.healthy).toBe(sets.length === 0);
    // Every offered option is usable, and is one of the sets the host accepts.
    expect(model.options.map(({ repairs }) => repairs)).toEqual(sets);
  });

  it('withholds every set while a card problem cannot be repaired here', () => {
    const primary = record('primary_0123', {
      status: 'invalid',
      reasons: ['ledger-count', 'primary-link'],
      owner: { relation: 'current', displayName: 'Alice', linkedByCurrentCard: false, linkingCardCount: 0 },
      actions: [],
    });
    const model = buildWorkshopDoctorModel(inspection([primary, dangling]));
    expect(model.unrepairable).toEqual([primary]);
    expect(model.options).toEqual([{ kind: 'remove-links', keep: null, repairs: null }]);
    const linked = buildWorkshopDoctorModel(inspection([primary, record('linked_01234', {
      status: 'detached',
      owner: { relation: 'none', displayName: null, linkedByCurrentCard: true, linkingCardCount: 1 },
      actions: ['unbind', 'delete'],
    })]));
    expect(linked.deletable[0]?.repairs).toBeNull();
  });
});

describe('Workshop migration sources', () => {
  it('uses readable manual lists regardless of ownership or repair status', () => {
    const damagedClaim = record('damaged_01234', {
      status: 'invalid', reasons: ['invalid-binding'], actions: ['detach'],
    });
    const unreadable = record('unreadable_01234', { installation: null, status: 'unreadable' });
    const automaticOnly = record('automatic_01234', {
      installation: { revision: 1, packages: [
        { packageId: 'mod:pub.dep', displayName: 'Dependency', version: '2.0.0', installationOwnership: 'automatic' },
      ] },
    });
    const sources = buildWorkshopMigrationSources(inspection([damagedClaim, unreadable, automaticOnly]));
    expect(sources.map(({ record, packages }) => ({ handle: record?.handle, packages }))).toEqual([
      { handle: damagedClaim.handle, packages: [{ packageId: 'mod:pub.one', displayName: 'One' }] },
    ]);
  });
});
