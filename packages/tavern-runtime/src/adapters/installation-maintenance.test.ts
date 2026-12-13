// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';

import { WORKSHOP_TAVERN_READ_LIMITS } from '@daoyuan/domain/tavern/read-limits';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import { WORKSHOP_TAVERN_BINDING_ENTRY_NAME, WORKSHOP_TAVERN_LEDGER_ENTRY_NAME } from '../domain';
import {
  WorkshopTavernAdapterError,
  WorkshopTavernMutationConflictError,
  createSillyTavernWorkshopAdapter,
} from './silly-tavern';
import { runPromise } from '@daoyuan/effect-kit/run';

const prefix = 'DaoYuan Workshop · ';

function control(name: string) {
  return { uid: 0, name, enabled: false, content: '' };
}

function createHost(
  worldbooks: Readonly<Record<string, readonly unknown[] | Error>>,
  additional: readonly string[] = [],
) {
  const reads: string[] = [];
  return {
    reads,
    host: {
      getCurrentCharacterId: () => 'character.png',
      getCurrentCharacterName: () => 'Character',
      getWorldbookNames: () => Object.keys(worldbooks),
      getCharWorldbookNames: () => ({ primary: null, additional: [...additional] }),
      getWorldbook: (name: unknown) => {
        reads.push(String(name));
        const value = worldbooks[String(name)];
        if (value instanceof Error) throw value;
        return value;
      },
      readWorkshopWorldbookSnapshot: () => ({ status: 'absent' }),
      captureWorkshopCharacterRegexes: () => ({ target: { sessionIndex: 1, avatar: 'character.png' }, rawRegexes: [] }),
      captureWorkshopRegexExecution: () => null,
      getWorkshopGlobalRegexes: () => [],
      getWorkshopPresetRegexes: () => [],
      mutateWorkshopCharacterRegexes: () => undefined,
      setWorkshopWorldbookEntriesEnabled: () => undefined,
      createOrReplaceWorldbook: () => undefined,
      rebindWorkshopCharacterWorldbooks: () => undefined,
    },
  };
}

describe('SillyTavern installation maintenance reads and writes', () => {
  it('lists an unreadable book as a row and tolerates links to missing books', async () => {
    const { host } = createHost({
      Unrelated: [],
      [`${prefix}readable`]: [control(WORKSHOP_TAVERN_BINDING_ENTRY_NAME), { uid: 2, name: 'Lore' }],
      [`${prefix}broken`]: new Error('private host failure'),
      [`${prefix}detached`]: [control(WORKSHOP_TAVERN_LEDGER_ENTRY_NAME)],
    }, [`${prefix}missing`]);
    const adapter = createSillyTavernWorkshopAdapter(host);
    // The ownership scan fails closed on the same state.
    await expect(runPromise(adapter.scanOwnership())).rejects.toBeInstanceOf(WorkshopTavernAdapterError);

    const scan = await runPromise(adapter.scanInstallations());
    expect(scan.bindings.additional).toEqual([`${prefix}missing`]);
    expect(scan.workshopWorldbookNames).toEqual([`${prefix}readable`, `${prefix}broken`, `${prefix}detached`]);
    expect(scan.omittedBookCount).toBe(0);
    expect(scan.books).toEqual([
      { name: `${prefix}readable`, status: 'read', controls: [expect.objectContaining({ kind: 'binding' })] },
      {
        name: `${prefix}broken`,
        status: 'unreadable',
        diagnostic: { stage: 'ownership-scan', field: 'worldbook-control-entry', reason: 'unexpected-error' },
      },
      { name: `${prefix}detached`, status: 'read', controls: [expect.objectContaining({ kind: 'ledger' })] },
    ]);
    expect(JSON.stringify(scan.books)).not.toContain('private host failure');
  });

  it('reads the current card\'s books first and counts books past the budgets', async () => {
    const books: Record<string, unknown[]> = {};
    for (let index = 0; index <= WORKSHOP_TAVERN_READ_LIMITS.worldbooks; index += 1) {
      books[`${prefix}${String(index).padStart(5, '0')}`] = [];
    }
    const linked = `${prefix}${String(WORKSHOP_TAVERN_READ_LIMITS.worldbooks).padStart(5, '0')}`;
    const { host, reads } = createHost(books, [linked]);
    const scan = await runPromise(createSillyTavernWorkshopAdapter(host).scanInstallations());
    expect(reads[0]).toBe(linked);
    expect(scan.books).toHaveLength(WORKSHOP_TAVERN_READ_LIMITS.worldbooks);
    expect(scan.omittedBookCount).toBe(1);

    const crowded = createHost({
      [`${prefix}large`]: Array.from({ length: WORKSHOP_TAVERN_READ_LIMITS.entries + 1 }, () => (
        control(WORKSHOP_TAVERN_LEDGER_ENTRY_NAME)
      )),
      [`${prefix}small`]: [control(WORKSHOP_TAVERN_LEDGER_ENTRY_NAME)],
    });
    const partial = await runPromise(createSillyTavernWorkshopAdapter(crowded.host).scanInstallations());
    expect(partial.books.map(({ name }) => name)).toEqual([`${prefix}small`]);
    expect(partial.omittedBookCount).toBe(1);
  });

  it('describes other cards\' links through the optional owner function', async () => {
    const { host } = createHost({});
    expect(createSillyTavernWorkshopAdapter(host).installationMaintenance)
      .toEqual({ characterLinks: false, detachWorldbookBinding: false, deleteWorldbook: false });
    await expect(runPromise(createSillyTavernWorkshopAdapter(host).describeCharacterLinks([]))).rejects.toMatchObject({
      diagnostic: { reason: 'host-capability-unavailable' },
    });

    const links = { cards: [{ characterKey: 'bob', characterId: 'bob.png', displayName: 'Bob', worldbookNames: [`${prefix}b`] }], complete: true };
    const describe = vi.fn((_input: unknown) => links);
    const adapter = createSillyTavernWorkshopAdapter({ ...host, describeWorkshopCharacterLinks: describe });
    expect(adapter.installationMaintenance).toEqual({ characterLinks: true, detachWorldbookBinding: false, deleteWorldbook: false });
    await expect(runPromise(adapter.describeCharacterLinks(['bob.png', 'bob.png']))).resolves.toEqual(links);
    expect(describe).toHaveBeenCalledWith({ characterIds: ['bob.png'], signal: expect.any(AbortSignal) });

    describe.mockReturnValueOnce({ ...links, characterIds: ['leak'] } as never);
    await expect(runPromise(adapter.describeCharacterLinks([]))).rejects.toBeInstanceOf(WorkshopTavernAdapterError);
  });

  it('reads a repair target\'s raw fingerprint even when an entry cannot be projected', async () => {
    const raw = { entries: { 0: { uid: 0, comment: 'Edited', position: 'nowhere' } }, extra: 1 };
    const { host } = createHost({});
    const adapter = createSillyTavernWorkshopAdapter({
      ...host,
      readWorkshopWorldbookSnapshot: () => ({ status: 'present', raw, entries: Object.values(raw.entries) }),
    });
    await expect(runPromise(adapter.readWorldbook(`${prefix}b`))).rejects.toBeInstanceOf(WorkshopTavernAdapterError);
    await expect(runPromise(adapter.readWorldbook(`${prefix}b`, { fingerprintOnly: true }))).resolves.toEqual({
      name: `${prefix}b`, entries: [], rawFingerprint: requireCanonicalJson(raw), unusableItems: [],
    });
  });

  it('deletes only a Workshop book, with its captured fingerprint as the precondition', async () => {
    const { host } = createHost({});
    const remove = vi.fn(async () => true);
    const adapter = createSillyTavernWorkshopAdapter({ ...host, deleteWorldbook: remove });
    const expected = { name: `${prefix}b`, entries: [], rawFingerprint: '{"entries":{}}', unusableItems: [] };
    await runPromise(adapter.deleteWorldbook(`${prefix}b`, expected));
    expect(remove).toHaveBeenCalledWith(`${prefix}b`, '{"entries":{}}', undefined);

    await expect(runPromise(adapter.deleteWorldbook('Personal notes', { ...expected, name: 'Personal notes' })))
      .rejects.toBeInstanceOf(WorkshopTavernMutationConflictError);
    remove.mockRejectedValueOnce({ code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT', owner: 'daoyuan-workshop-tavern-owner' });
    await expect(runPromise(adapter.deleteWorldbook(`${prefix}b`, expected))).rejects.toBeInstanceOf(WorkshopTavernMutationConflictError);
    expect(remove).toHaveBeenCalledTimes(2);

    await expect(runPromise(createSillyTavernWorkshopAdapter(host).deleteWorldbook(`${prefix}b`, expected))).rejects.toMatchObject({
      submission: 'not-submitted',
      diagnostic: { stage: 'apply-write', reason: 'host-capability-unavailable' },
    });
  });
});
