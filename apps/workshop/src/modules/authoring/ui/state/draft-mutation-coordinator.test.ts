import { WorkshopDataError } from '@/modules/client-data';
import { WorkshopAuthoringApiError } from '../api/request';
import { presentDraftSaveMessage } from '../failures';
import { describe, expect, it, vi } from 'vitest';

import {
  DraftMutationObservationError,
  DraftMutationCoordinator,
  DraftMutationRequestError,
  DraftRevisionConflictError,
  DraftStructuralReloadError,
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
  it('blocks an older section instead of saving its content with a newer shell revision', async () => {
    const save = vi.fn();
    const coordinator = new DraftMutationCoordinator({ draftId: 'draft-1', revision: 8 });
    coordinator.register('basic', {
      revision: 7,
      value: { title: '较旧的内容' },
    }, { load: vi.fn(), save });

    expect(coordinator.getSnapshot()).toMatchObject({ revision: 8, blocked: true });
    coordinator.update('basic', { title: '保留本地输入' });
    await expect(coordinator.flush('basic')).rejects.toBeInstanceOf(DraftRevisionConflictError);
    expect(coordinator.read('basic')).toMatchObject({
      state: 'conflict', value: { title: '保留本地输入' },
    });
    expect(save).not.toHaveBeenCalled();
  });

  it('saves a newer section using the revision belonging to its content', async () => {
    const save = vi.fn(async () => ({ revision: 9, changed: true }));
    const coordinator = new DraftMutationCoordinator({ draftId: 'draft-1', revision: 7 });
    coordinator.register('basic', {
      revision: 8,
      value: { title: '最新内容' },
    }, { load: vi.fn(), save });

    coordinator.update('basic', { title: '作者输入' });
    await coordinator.flush('basic');
    expect(save).toHaveBeenCalledWith({ title: '作者输入' }, 8);
    expect(coordinator.getSnapshot()).toMatchObject({ revision: 9, blocked: false });
  });

  it('labels a failed save before validation as the save that actually failed', async () => {
    const failureId = '01890d57-02d8-7cc1-98a1-123456789aff';
    let validationStarted = false;
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 3, value: { title: 'Original' } }),
      save: async () => {
        throw new WorkshopAuthoringApiError(503, 'SERVICE_UNAVAILABLE', 'private save detail', failureId);
      },
    });
    coordinator.update('basic', { title: 'Keep my edit' });

    await expect(coordinator.structural('basic', 'validate_draft', async (revision) => {
      validationStarted = true;
      return { revision };
    })).rejects.toMatchObject({ status: 503 });

    expect(validationStarted).toBe(false);
    expect(coordinator.read('basic')).toMatchObject({
      value: { title: 'Keep my edit' },
      state: 'error',
      operation: 'draft_save',
      code: 'SERVICE_UNAVAILABLE',
      failureId,
    });
  });

  it('retains validation diagnostics when reconciliation cannot confirm its outcome', async () => {
    const failureId = '01890d57-02d8-7cc1-98a1-123456789aff';
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 4, value: { title: 'Newer persisted content' } }),
      save: async (_value, revision) => ({ revision, changed: false }),
    });

    await expect(coordinator.structural('basic', 'validate_draft', async () => {
      throw new DraftMutationRequestError('private transport detail', true, failureId, 'SERVICE_UNAVAILABLE');
    })).rejects.toBeInstanceOf(DraftRevisionConflictError);

    expect(coordinator.getSnapshot().blocked).toBe(true);
    expect(coordinator.read('basic')).toMatchObject({
      state: 'conflict',
      operation: 'validate_draft',
      code: 'SERVICE_UNAVAILABLE',
      failureId,
    });
  });

  it('preserves quota guidance and unsaved input without reconciling a rejected write', async () => {
    const load = vi.fn();
    const failureId = '01890d57-02d8-7cc1-98a1-123456789aff';
    const save = vi.fn().mockRejectedValueOnce(new WorkshopAuthoringApiError(
      413, 'MUTABLE_DRAFT_QUOTA_EXCEEDED', 'private usage detail', failureId,
    )).mockResolvedValue({ revision: 4, changed: true });
    const coordinator = coordinatorWith({
      load,
      save,
    });
    coordinator.update('basic', { title: '尚未保存的标题' });
    await expect(coordinator.flush('basic')).rejects.toMatchObject({ status: 413 });
    expect(coordinator.read('basic')).toMatchObject({
      state: 'error', value: { title: '尚未保存的标题' },
      code: 'MUTABLE_DRAFT_QUOTA_EXCEEDED', failureId,
    });
    expect(presentDraftSaveMessage(coordinator.read('basic').message, 'en')).toContain("unpublished content");
    expect(coordinator.shouldWarnBeforeUnload()).toBe(true);
    expect(load).not.toHaveBeenCalled();
    await coordinator.flush('basic');
    expect(coordinator.read('basic')).toMatchObject({ state: 'clean', code: null, failureId: null });
    expect(coordinator.shouldWarnBeforeUnload()).toBe(false);
  });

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

  it.each([
    {
      name: 'binding',
      expectedGeneration: 0,
      expectedRevision: 3,
      isBindingCurrent: () => false,
      code: 'CURRENT_SECTION_CHANGED',
    },
    {
      name: 'generation',
      expectedGeneration: 1,
      expectedRevision: 3,
      isBindingCurrent: () => true,
      code: 'CURRENT_SECTION_CHANGED',
    },
    {
      name: 'revision',
      expectedGeneration: 0,
      expectedRevision: 2,
      isBindingCurrent: () => true,
      code: 'DRAFT_REVISION_CHANGED',
    },
  ] as const)('rejects a stale Agent $name observation with zero side effects', async ({
    code,
    expectedGeneration,
    expectedRevision,
    isBindingCurrent,
  }) => {
    const save = vi.fn(async (_value: SectionValue, revision: number) => ({
      revision: revision + 1,
      changed: true,
    }));
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 3, value: { title: '旧标题' } }),
      save,
    });
    const listener = vi.fn();
    coordinator.subscribe(listener);
    const before = coordinator.getSnapshot();

    const operation = coordinator.agentReplaceAndFlush({
      sectionId: 'basic',
      expectedGeneration,
      expectedRevision,
      value: { title: 'Agent 标题' },
      isBindingCurrent,
    });

    const error = await operation.catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(DraftMutationObservationError);
    expect(error).toMatchObject({ code });
    expect(coordinator.getSnapshot()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('replaces and immediately persists an Agent value through the section adapter', async () => {
    const save = vi.fn(async (_value: SectionValue, revision: number) => ({
      revision: revision + 1,
      changed: true,
    }));
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 4, value: { title: 'Agent 标题' } }),
      save,
    });

    const result = await coordinator.agentReplaceAndFlush({
      sectionId: 'basic',
      expectedGeneration: 0,
      expectedRevision: 3,
      value: { title: 'Agent 标题' },
      isBindingCurrent: () => true,
    });

    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ title: 'Agent 标题' }, 3);
    expect(result).toEqual({
      revision: 4,
      generation: 1,
      savedGeneration: 1,
      state: 'clean',
    });
    expect(coordinator.read<SectionValue>('basic')).toMatchObject({
      value: { title: 'Agent 标题' },
      generation: 1,
      savedGeneration: 1,
      state: 'clean',
    });
  });

  it('fails closed before structural work while an Agent replacement is unsaved', async () => {
    const saveFailure = new Error('请求已拒绝');
    const save = vi.fn(async () => {
      throw saveFailure;
    });
    const mutate = vi.fn(async (revision: number) => ({ revision: revision + 1 }));
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 3, value: { title: '旧标题' } }),
      save,
    });

    await expect(coordinator.agentReplaceAndFlush({
      sectionId: 'basic',
      expectedGeneration: 0,
      expectedRevision: 3,
      value: { title: '尚未保存的 Agent 标题' },
      isBindingCurrent: () => true,
    })).rejects.toBe(saveFailure);
    expect(coordinator.read<SectionValue>('basic')).toMatchObject({
      value: { title: '尚未保存的 Agent 标题' },
      generation: 1,
      savedGeneration: 0,
      dirtyOrigin: 'agent',
      state: 'error',
    });

    const operation = coordinator.agentStructural({
      operation: 'validate_draft',
      sectionId: 'basic',
      expectedRevision: 3,
      mutate,
      reloadSectionIds: ['basic'],
    });

    await expect(operation).rejects.toMatchObject({
      code: 'DRAFT_SAVE_PENDING',
    });
    expect(save).toHaveBeenCalledOnce();
    expect(mutate).not.toHaveBeenCalled();
    expect(coordinator.getSnapshot().revision).toBe(3);
  });

  it('preserves human input made while an Agent replacement is saving', async () => {
    const first = deferred<Readonly<{ revision: number; changed: boolean }>>();
    const savedTitles: string[] = [];
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 5, value: { title: '人工最终值' } }),
      save: async (value, revision) => {
        savedTitles.push(value.title);
        return savedTitles.length === 1
          ? first.promise
          : { revision: revision + 1, changed: true };
      },
    });

    const operation = coordinator.agentReplaceAndFlush({
      sectionId: 'basic',
      expectedGeneration: 0,
      expectedRevision: 3,
      value: { title: 'Agent 标题' },
      isBindingCurrent: () => true,
    });
    await Promise.resolve();
    await Promise.resolve();
    coordinator.update('basic', { title: '人工最终值' });
    first.resolve({ revision: 4, changed: true });

    await expect(operation).resolves.toEqual({
      revision: 5,
      generation: 2,
      savedGeneration: 2,
      state: 'clean',
    });
    expect(savedTitles).toEqual(['Agent 标题', '人工最终值']);
    expect(coordinator.read<SectionValue>('basic')).toMatchObject({
      value: { title: '人工最终值' },
      state: 'clean',
    });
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

    await coordinator.structural('basic', 'attach_image', async (revision) => {
      order.push(`mutation:${revision}`);
      return { revision: revision + 1 };
    });

    expect(order).toEqual(['save:3', 'mutation:4', 'load']);
    expect(coordinator.getSnapshot().revision).toBe(5);
  });

  it('rejects a stale Agent structural observation before flushing human input', async () => {
    const save = vi.fn(async (_value: SectionValue, revision: number) => ({
      revision: revision + 1,
      changed: true,
    }));
    const mutate = vi.fn(async (revision: number) => ({ revision: revision + 1 }));
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 3, value: { title: '人工输入' } }),
      save,
    });
    coordinator.update('basic', { title: '人工输入' });
    const before = coordinator.getSnapshot();

    const operation = coordinator.agentStructural({
      operation: 'validate_draft',
      sectionId: 'basic',
      expectedRevision: 2,
      mutate,
      reloadSectionIds: ['basic'],
    });

    const error = await operation.catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(DraftMutationObservationError);
    expect(error).toMatchObject({ code: 'DRAFT_REVISION_CHANGED' });
    expect(coordinator.getSnapshot()).toBe(before);
    expect(save).not.toHaveBeenCalled();
    expect(mutate).not.toHaveBeenCalled();
  });

  it('flushes every human-dirty section before an Agent structural mutation', async () => {
    const order: string[] = [];
    const coordinator = coordinatorWith({
      load: async () => {
        order.push('load:basic');
        return { revision: 6, value: { title: '基本信息' } };
      },
      save: async (_value, revision) => {
        order.push(`save:basic:${revision}`);
        return { revision: revision + 1, changed: true };
      },
    });
    coordinator.register('readme', {
      revision: 3,
      value: { title: '旧说明' },
    }, {
      load: async () => {
        order.push('load:readme');
        return { revision: 6, value: { title: '新说明' } };
      },
      save: async (_value, revision) => {
        order.push(`save:readme:${revision}`);
        return { revision: revision + 1, changed: true };
      },
    });
    coordinator.register('clean', {
      revision: 3,
      value: { title: '不受影响' },
    }, {
      load: async () => {
        order.push('load:clean');
        return { revision: 6, value: { title: '不应读取' } };
      },
      save: async (_value, revision) => ({ revision, changed: false }),
    });
    coordinator.update('basic', { title: '基本信息' });
    coordinator.update('readme', { title: '新说明' });

    const result = await coordinator.agentStructural({
      operation: 'validate_draft',
      sectionId: 'basic',
      expectedRevision: 3,
      mutate: async (revision) => {
        order.push(`mutation:${revision}`);
        return { revision: revision + 1, createdId: 'entry-1' } as const;
      },
      reloadSectionIds: ['readme', 'missing'],
    });

    expect(result).toEqual({ revision: 6, createdId: 'entry-1' });
    expect(order).toEqual([
      'save:basic:3',
      'save:readme:4',
      'mutation:5',
      'load:readme',
    ]);
    expect(coordinator.getSnapshot().revision).toBe(6);
    expect(coordinator.read<SectionValue>('basic')).toMatchObject({ state: 'clean' });
    expect(coordinator.read<SectionValue>('readme')).toMatchObject({
      value: { title: "新说明" },
      state: 'clean',
    });
  });

  it.each(['unavailable', 'stale revision'])('reports a committed Agent structural mutation whose mounted reload is %s', async (failure) => {
    const coordinator = coordinatorWith({
      load: async () => {
        if (failure === 'stale revision') return { revision: 3, value: { title: '旧标题' } };
        throw new Error("Read failed");
      },
      save: async (_value, revision) => ({ revision, changed: false }),
    });

    const operation = coordinator.agentStructural({
      operation: 'validate_draft',
      sectionId: 'basic',
      expectedRevision: 3,
      mutate: async (revision) => ({ revision: revision + 1, createdId: 'entry-1' }),
      reloadSectionIds: ['basic'],
    });

    const error = await operation.catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(DraftStructuralReloadError);
    expect(error).toMatchObject({
      code: 'DRAFT_RELOAD_REQUIRED',
      committed: true,
    });
    expect(coordinator.getSnapshot()).toMatchObject({ revision: 4, blocked: true });
    expect(coordinator.read<SectionValue>('basic')).toMatchObject({ state: 'conflict' });
    expect(presentDraftSaveMessage(coordinator.read('basic').message, 'en')).toContain('Changes applied');
  });

  it.each(['http', 'network', 'decode', 'unknown'] as const)('keeps acknowledged structural results and attributes %s reload diagnostics to the failing section', async (kind) => {
    const failureId = '01890d57-02d8-7cc1-98a1-123456789aff';
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 4, value: { title: '已更新' } }),
      save: async (_value, revision) => ({ revision, changed: false }),
    });
    coordinator.register('readme', { revision: 3, value: { title: '保留说明' } }, {
      load: async () => {
        if (kind === 'unknown') throw new Error('private read detail');
        throw new WorkshopDataError(kind, 'private read detail', kind === 'http' ? 503 : null, 'SERVICE_UNAVAILABLE', undefined, failureId);
      },
      save: async (_value, revision) => ({ revision, changed: false }),
    });

    await expect(coordinator.agentStructural({
      operation: 'validate_draft',
      sectionId: 'basic',
      expectedRevision: 3,
      mutate: async (revision) => ({ revision: revision + 1 }),
      reloadSectionIds: ['basic', 'readme'],
    })).rejects.toMatchObject({ code: 'DRAFT_RELOAD_REQUIRED', committed: true });

    expect(coordinator.getSnapshot()).toMatchObject({ revision: 4, blocked: true });
    expect(coordinator.read('basic')).toMatchObject({ code: null, failureId: null });
    expect(coordinator.read('basic').operation).toBeUndefined();
    expect(coordinator.read('readme')).toMatchObject({
      value: { title: "保留说明" },
      state: 'conflict',
      code: kind === 'unknown' ? null : 'SERVICE_UNAVAILABLE',
      failureId: kind === 'unknown' ? null : failureId,
      operation: 'validate_draft',
    });
    const message = presentDraftSaveMessage(coordinator.read('readme').message, 'en');
    expect(message).toMatch(/Changes applied.*Reload/i);
    expect(message).not.toMatch(/操作未完成|操作结果尚未确认|private read detail/u);
  });

  it('flushes retained human input without reloading its unmounted section', async () => {
    const load = vi.fn(async () => ({
      revision: 5,
      value: { title: '不应重新挂载' },
    }));
    const save = vi.fn(async (_value: SectionValue, revision: number) => ({
      revision: revision + 1,
      changed: true,
    }));
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 5, value: { title: '基本信息' } }),
      save: async (_value, revision) => ({ revision, changed: false }),
    });
    coordinator.register('readme', {
      revision: 3,
      value: { title: '旧说明' },
    }, { load, save });
    coordinator.update('readme', { title: '卸载前输入' });
    coordinator.unregister('readme');
    expect(coordinator.getSnapshot().sections).toHaveProperty('readme');

    const result = await coordinator.agentStructural({
      operation: 'validate_draft',
      sectionId: 'basic',
      expectedRevision: 3,
      mutate: async (revision) => ({ revision: revision + 1 }),
      reloadSectionIds: ['readme'],
    });

    expect(result).toEqual({ revision: 5 });
    expect(save).toHaveBeenCalledWith({ title: '卸载前输入' }, 3);
    expect(load).not.toHaveBeenCalled();
  });

  it('leaves a structural section clean when the removed item is not reloaded', async () => {
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 3, value: { title: '原内容' } }),
      save: async (_value, revision) => ({ revision, changed: false }),
    });

    await coordinator.structural('basic', 'attach_image', async (revision) => ({ revision: revision + 1 }), []);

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

  it('blocks an uncertain save when matching content belongs to an older revision', async () => {
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 2, value: { title: 'Keep my edit' } }),
      save: async () => {
        throw new DraftMutationRequestError(
          'private transport detail', true, null, 'SERVICE_UNAVAILABLE',
        );
      },
    });
    coordinator.update('basic', { title: 'Keep my edit' });

    await expect(coordinator.flush('basic')).rejects.toThrow(DraftRevisionConflictError);

    expect(coordinator.getSnapshot()).toMatchObject({ revision: 3, blocked: true });
    expect(coordinator.read<SectionValue>('basic')).toMatchObject({
      value: { title: 'Keep my edit' },
      generation: 1,
      savedGeneration: 0,
      state: 'conflict',
    });
    expect(coordinator.shouldWarnBeforeUnload()).toBe(true);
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

    await expect(coordinator.structural('basic', 'attach_image', async () => {
      throw new DraftMutationRequestError('连接中断', true, '01890d57-02d8-7cc1-98a1-123456789aff', 'SERVICE_UNAVAILABLE');
    })).rejects.toThrow(DraftMutationRequestError);

    expect(coordinator.getSnapshot()).toMatchObject({ revision: 3, blocked: false });
    expect(coordinator.read<SectionValue>('basic')).toMatchObject({
      state: 'error', code: 'SERVICE_UNAVAILABLE', failureId: '01890d57-02d8-7cc1-98a1-123456789aff',
    });
  });

  it('blocks the revision chain when an uncertain structural request may have committed', async () => {
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 4, value: { title: '服务器已改变' } }),
      save: async (_value, revision) => ({ revision, changed: false }),
    });

    await expect(coordinator.structural('basic', 'attach_image', async () => {
      throw new DraftMutationRequestError('连接中断', true);
    })).rejects.toThrow(DraftRevisionConflictError);

    expect(coordinator.getSnapshot()).toMatchObject({ blocked: true });
    expect(coordinator.read<SectionValue>('basic')).toMatchObject({ state: 'conflict' });
  });

  it('acknowledges a committed structural mutation but blocks when its refresh fails', async () => {
    const coordinator = coordinatorWith({
      load: async () => {
        throw new Error("Read failed");
      },
      save: async (_value, revision) => ({ revision, changed: false }),
    });

    await expect(coordinator.structural(
      'basic',
      'attach_image',
      async (revision) => ({ revision: revision + 1 }),
    )).resolves.toBeUndefined();

    expect(coordinator.getSnapshot()).toMatchObject({ revision: 4, blocked: true });
    expect(coordinator.read<SectionValue>('basic')).toMatchObject({ state: 'conflict' });
    expect(presentDraftSaveMessage(coordinator.read('basic').message, 'en')).toContain('Changes applied');
  });

  it('keeps a structural failure visible when a plain flush has nothing to save', async () => {
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 3, value: { title: '旧标题' } }),
      save: async (_value, revision) => ({ revision, changed: false }),
    });

    await expect(coordinator.structural(
      'basic',
      'attach_image',
      async () => {
        throw new WorkshopAuthoringApiError(409, 'ASSET_PATH_CONFLICT', 'path taken');
      },
      ['basic'],
    )).rejects.toMatchObject({ status: 409 });
    expect(coordinator.read('basic')).toMatchObject({
      state: 'error',
      code: 'ASSET_PATH_CONFLICT',
      operation: 'attach_image',
    });

    // Saving with no pending changes must not hide this failure as a saved result.
    await expect(coordinator.flush('basic')).resolves.toBeUndefined();
    expect(coordinator.read('basic')).toMatchObject({
      state: 'error',
      code: 'ASSET_PATH_CONFLICT',
      operation: 'attach_image',
    });
  });

  it('clears the recorded operation after a structural mutation succeeds', async () => {
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 4, value: { title: '旧标题' } }),
      save: async (_value, revision) => ({ revision, changed: false }),
    });

    await coordinator.structural(
      'basic',
      'attach_image',
      async (revision) => ({ revision: revision + 1 }),
      ['basic'],
    );

    const snapshot = coordinator.read('basic');
    expect(snapshot.state).toBe('clean');
    expect(snapshot.operation).toBeUndefined();
  });
});
