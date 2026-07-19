import { describe, expect, it, jest } from '@jest/globals';

import {
  DraftMutationCoordinator,
  DraftMutationRequestError,
  DraftRevisionConflictError,
  type DraftSectionAdapter,
} from './draft-mutation-coordinator';

type SectionValue = Readonly<{ title: string }>;

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<Value>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function coordinatorWith(adapter: DraftSectionAdapter<SectionValue>) {
  const coordinator = new DraftMutationCoordinator({ draftId: 'draft-1', revision: 3 });
  coordinator.register('basic', {
    revision: 3,
    value: { title: '旧标题' },
  }, adapter);
  return coordinator;
}

describe('DraftMutationCoordinator', () => {
  it('acknowledges only the generation that was actually sent', async () => {
    const first = deferred<Readonly<{ revision: number; changed: boolean }>>();
    const saves: SectionValue[] = [];
    const save = jest.fn(async (value: SectionValue) => {
      saves.push(value);
      if (saves.length === 1) return first.promise;
      return { revision: 5, changed: true };
    });
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 5, value: { title: '第三版' } }),
      save,
    });

    coordinator.update('basic', { title: '第二版' });
    const flushing = coordinator.flush('basic');
    await Promise.resolve();
    coordinator.update('basic', { title: '第三版' });
    first.resolve({ revision: 4, changed: true });
    await flushing;

    expect(saves).toEqual([{ title: '第二版' }, { title: '第三版' }]);
    expect(save.mock.calls).toEqual([
      [{ title: '第二版' }, 3],
      [{ title: '第三版' }, 4],
    ]);
    expect(coordinator.read<SectionValue>('basic')).toMatchObject({
      value: { title: '第三版' },
      generation: 2,
      savedGeneration: 2,
      state: 'clean',
    });
    expect(coordinator.getSnapshot().revision).toBe(5);
  });

  it('serializes section saves and structural mutations on one revision chain', async () => {
    const order: string[] = [];
    const coordinator = coordinatorWith({
      load: async () => {
        order.push('load');
        return { revision: 5, value: { title: '保存后' } };
      },
      save: async (_value, revision) => {
        order.push(`save:${revision}`);
        return { revision: revision + 1, changed: true };
      },
    });
    coordinator.update('basic', { title: '保存后' });

    await coordinator.structural('basic', async (revision) => {
      order.push(`mutation:${revision}`);
      return { revision: revision + 1 };
    });

    expect(order).toEqual(['save:3', 'mutation:4', 'load']);
    expect(coordinator.getSnapshot().revision).toBe(5);
  });

  it('leaves a structural section clean when the removed item is not reloaded', async () => {
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 3, value: { title: '原内容' } }),
      save: async (_value, revision) => ({ revision, changed: false }),
    });

    await coordinator.structural('basic', async (revision) => ({ revision: revision + 1 }), []);

    expect(coordinator.read<SectionValue>('basic')).toMatchObject({ state: 'clean' });
    expect(coordinator.shouldWarnBeforeUnload()).toBe(false);
  });

  it('stops the global queue on revision conflict while retaining local input', async () => {
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 4, value: { title: '其它页面' } }),
      save: async () => {
        throw new DraftRevisionConflictError();
      },
    });
    coordinator.update('basic', { title: '我的未保存输入' });

    await expect(coordinator.flush('basic')).rejects.toThrow(DraftRevisionConflictError);

    expect(coordinator.getSnapshot().blocked).toBe(true);
    expect(coordinator.read<SectionValue>('basic')).toMatchObject({
      value: { title: '我的未保存输入' },
      state: 'conflict',
    });
    expect(coordinator.shouldWarnBeforeUnload()).toBe(true);
    await expect(coordinator.flush('basic')).rejects.toThrow(DraftRevisionConflictError);
  });

  it('accepts an uncertain response only after the same section reconciles exactly', async () => {
    const load = jest.fn(async () => ({
      revision: 4,
      value: { title: '已经保存' },
    }));
    const coordinator = coordinatorWith({
      load,
      save: async () => {
        throw new DraftMutationRequestError('连接中断', true);
      },
    });
    coordinator.update('basic', { title: '已经保存' });

    await coordinator.flush('basic');

    expect(load).toHaveBeenCalledTimes(1);
    expect(coordinator.getSnapshot()).toMatchObject({ revision: 4, blocked: false });
    expect(coordinator.read<SectionValue>('basic')).toMatchObject({
      savedGeneration: 1,
      state: 'clean',
    });
  });

  it('accepts semantically equal JSON after a response loss changes object key order', async () => {
    type RelationValue = Readonly<{
      dependencies: Readonly<Record<string, string>>;
      conflicts: Readonly<Record<string, string>>;
    }>;
    const coordinator = new DraftMutationCoordinator({ draftId: 'draft-1', revision: 3 });
    coordinator.register<RelationValue>('relations', {
      revision: 3,
      value: { dependencies: {}, conflicts: {} },
    }, {
      load: async () => ({
        revision: 4,
        value: {
          dependencies: { 'mod:alpha': '^1.0.0', 'mod:beta': '^2.0.0' },
          conflicts: {},
        },
      }),
      save: async () => {
        throw new DraftMutationRequestError('连接中断', true);
      },
    });
    coordinator.update<RelationValue>('relations', {
      dependencies: { 'mod:beta': '^2.0.0', 'mod:alpha': '^1.0.0' },
      conflicts: {},
    });

    await coordinator.flush('relations');

    expect(coordinator.getSnapshot()).toMatchObject({ revision: 4, blocked: false });
    expect(coordinator.read<RelationValue>('relations')).toMatchObject({
      savedGeneration: 1,
      state: 'clean',
    });
  });

  it('turns an ambiguous mismatched reconcile into a conflict', async () => {
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 4, value: { title: '其它内容' } }),
      save: async () => {
        throw new DraftMutationRequestError('连接中断', true);
      },
    });
    coordinator.update('basic', { title: '我的内容' });

    await expect(coordinator.flush('basic')).rejects.toThrow(DraftRevisionConflictError);

    expect(coordinator.getSnapshot().blocked).toBe(true);
    expect(coordinator.read<SectionValue>('basic').value).toEqual({ title: '我的内容' });
  });

  it('keeps the revision chain usable when an uncertain structural request provably did nothing', async () => {
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 3, value: { title: '旧标题' } }),
      save: async (_value, revision) => ({ revision, changed: false }),
    });

    await expect(coordinator.structural('basic', async () => {
      throw new DraftMutationRequestError('连接中断', true);
    })).rejects.toThrow(DraftMutationRequestError);

    expect(coordinator.getSnapshot()).toMatchObject({ revision: 3, blocked: false });
    expect(coordinator.read<SectionValue>('basic')).toMatchObject({ state: 'error' });
  });

  it('blocks the revision chain when an uncertain structural request may have committed', async () => {
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 4, value: { title: '服务器已改变' } }),
      save: async (_value, revision) => ({ revision, changed: false }),
    });

    await expect(coordinator.structural('basic', async () => {
      throw new DraftMutationRequestError('连接中断', true);
    })).rejects.toThrow(DraftRevisionConflictError);

    expect(coordinator.getSnapshot()).toMatchObject({ blocked: true });
    expect(coordinator.read<SectionValue>('basic')).toMatchObject({ state: 'conflict' });
  });

  it('acknowledges a committed structural mutation but blocks when its refresh fails', async () => {
    const coordinator = coordinatorWith({
      load: async () => {
        throw new Error('读取失败');
      },
      save: async (_value, revision) => ({ revision, changed: false }),
    });

    await expect(coordinator.structural(
      'basic',
      async (revision) => ({ revision: revision + 1 }),
    )).resolves.toBeUndefined();

    expect(coordinator.getSnapshot()).toMatchObject({ revision: 4, blocked: true });
    expect(coordinator.read<SectionValue>('basic')).toMatchObject({
      state: 'conflict',
      message: expect.stringContaining('操作已经完成'),
    });
  });
});
