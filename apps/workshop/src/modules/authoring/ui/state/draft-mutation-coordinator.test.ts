import { describe, expect, it, vi } from 'vitest';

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
  it('publishes only the section whose observable snapshot changed', () => {
    const adapter: DraftSectionAdapter<SectionValue> = {
      load: async () => ({ revision: 3, value: { title: '服务器内容' } }),
      save: async (_value, revision) => ({ revision, changed: false }),
    };
    const coordinator = coordinatorWith(adapter);
    coordinator.register('readme', {
      revision: 3,
      value: { title: '说明' },
    }, adapter);
    const basicListener = vi.fn();
    const readmeListener = vi.fn();
    coordinator.subscribeSection('basic', basicListener);
    coordinator.subscribeSection('readme', readmeListener);

    coordinator.update('basic', { title: '新标题' });

    expect(basicListener).toHaveBeenCalledTimes(1);
    expect(readmeListener).not.toHaveBeenCalled();
    expect(coordinator.getSectionSnapshot('readme')).toBe(
      coordinator.getSnapshot().sections.readme,
    );
  });

  it('coalesces concurrent flush requests into one serial write loop', async () => {
    const first = deferred<Readonly<{ revision: number; changed: boolean }>>();
    let activeWrites = 0;
    let maximumActiveWrites = 0;
    const savedTitles: string[] = [];
    const save = vi.fn(async (value: SectionValue, revision: number) => {
      activeWrites += 1;
      maximumActiveWrites = Math.max(maximumActiveWrites, activeWrites);
      savedTitles.push(value.title);
      try {
        if (savedTitles.length === 1) return await first.promise;
        return { revision: revision + 1, changed: true };
      } finally {
        activeWrites -= 1;
      }
    });
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 5, value: { title: '最终值' } }),
      save,
    });
    coordinator.update('basic', { title: '第一批' });

    const firstFlush = coordinator.flush('basic');
    const duplicateFlush = coordinator.flush('basic');
    await Promise.resolve();
    coordinator.update('basic', { title: '第二批' });
    const burstFlush = coordinator.flush('basic');
    first.resolve({ revision: 4, changed: true });
    await Promise.all([firstFlush, duplicateFlush, burstFlush]);

    expect(save).toHaveBeenCalledTimes(2);
    expect(savedTitles).toEqual(['第一批', '第二批']);
    expect(maximumActiveWrites).toBe(1);
    expect(coordinator.read<SectionValue>('basic')).toMatchObject({
      value: { title: '第二批' },
      state: 'clean',
    });
  });

  it('collapses a same-task input burst into one write of the latest value', async () => {
    const savedTitles: string[] = [];
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 4, value: { title: '最终值' } }),
      save: async (value, revision) => {
        savedTitles.push(value.title);
        return { revision: revision + 1, changed: true };
      },
    });

    coordinator.update('basic', { title: '第一键' });
    const flushing = coordinator.flush('basic');
    coordinator.update('basic', { title: '第二键' });
    coordinator.update('basic', { title: '第三键' });
    const duplicateFlush = coordinator.flush('basic');
    await Promise.all([flushing, duplicateFlush]);

    expect(savedTitles).toEqual(['第三键']);
    expect(coordinator.getSnapshot().revision).toBe(4);
    expect(coordinator.read<SectionValue>('basic')).toMatchObject({
      value: { title: '第三键' },
      state: 'clean',
    });
  });

  it('acknowledges only the generation that was actually sent', async () => {
    const first = deferred<Readonly<{ revision: number; changed: boolean }>>();
    const saves: SectionValue[] = [];
    const save = vi.fn(async (value: SectionValue) => {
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
    const load = vi.fn(async () => ({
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
