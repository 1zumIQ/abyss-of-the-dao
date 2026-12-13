import * as Fiber from 'effect/Fiber';
import { describe, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { fork, runPromise } from '@daoyuan/effect-kit/run';

import { persistNextVersionDraft } from './drizzle-persistence';
import type { CreateNextVersionDraftRecord } from './persistence';

const record = {
  actor: {
    profileId: '01890d57-02d8-7cc1-98a1-123456789abc',
    publisherId: `pub_v1_${'a'.repeat(32)}`,
    status: 'active',
    roles: [],
  },
  packageRecordId: '01890d57-02d8-7cc1-98a1-123456789abd',
  clientRequestId: '01890d57-02d8-7cc1-98a1-123456789abe',
  creationCommandHash: 'sha256:command',
  workItemId: '01890d57-02d8-7cc1-98a1-123456789abf',
  draftId: '01890d57-02d8-7cc1-98a1-123456789ac0',
} satisfies CreateNextVersionDraftRecord;

describe('next-version Draft persistence', () => {
  it('rolls the savepoint back without further queries when interrupted during the replay lookup', async () => {
    const events: string[] = [];
    const replayLock = gate();
    // Every query builder chain records its root call; the replay lock waits on the gate.
    const query = (name: string): unknown => new Proxy(() => {}, {
      get: (_target, property) => (property === 'then'
        ? (resolve: (rows: unknown[]) => void) => resolve([])
        : query(name)),
      apply: () => query(name),
    });
    const savepoint = new Proxy({}, {
      get: (_target, property) => {
        const name = String(property);
        if (name === 'execute') {
          return () => {
            events.push('replay lock');
            return replayLock.opened.then(() => []);
          };
        }
        return () => {
          events.push(name);
          return query(name);
        };
      },
    });
    const transaction = {
      transaction: async (body: (savepoint: unknown) => Promise<unknown>) => {
        try {
          const result = await body(savepoint);
          events.push('release savepoint');
          return result;
        } catch (error) {
          events.push('rollback to savepoint');
          throw error;
        }
      },
    } as unknown as WorkshopDatabaseTransaction;

    const fiber = fork(persistNextVersionDraft(transaction, record));
    await settleTasks();
    const interrupted = runPromise(Fiber.interrupt(fiber)).then(() => events.push('interrupt returned'));
    await settleTasks();
    replayLock.open();
    await interrupted;

    expect(events).toEqual(['replay lock', 'rollback to savepoint', 'interrupt returned']);
  });
});

function gate(): Readonly<{ opened: Promise<void>; open: () => void }> {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

async function settleTasks(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}
