import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import { WorkshopAuthoringApiError } from '../api/request';
import { presentDraftSaveMessage } from '../failures';
import { readRelatedFailures } from '@daoyuan/effect-kit/failure-run';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DraftMutationObservationError,
  DraftMutationCoordinator,
  DraftMutationRequestError,
  DraftRevisionConflictError,
  DraftStructuralReloadError,
  type DraftSectionAdapter,
} from './draft-mutation-coordinator';
import { draftNavigationBlockReason } from './navigation-guard';

type SectionValue = Readonly<{ title: string }>;

const { signal } = new AbortController();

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
  afterEach(() => { vi.unstubAllGlobals(); });

  it('keeps the read that could not confirm a save beside the save it follows', async () => {
    const lost = new DraftMutationRequestError('connection lost', true);
    const unread = new WorkshopDataError('request-failed', 'offline');
    const coordinator = coordinatorWith({
      load: async () => { throw unread; },
      save: async () => { throw lost; },
    });
    coordinator.update('basic', { title: '新标题' });

    const conflict = await coordinator.flush('basic').catch((error: unknown) => error);

    expect(conflict).toMatchObject({ code: 'DRAFT_REVISION_CONFLICT', cause: lost });
    expect(readRelatedFailures(conflict)).toEqual([unread]);
  });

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

    expect(coordinator.getSnapshot()).toMatchObject({ revision: 3, blocked: true });
    expect(coordinator.read('basic')).toMatchObject({
      value: { title: '旧标题' },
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
    expect(draftNavigationBlockReason(coordinator.getSnapshot())).not.toBeNull();
    expect(load).not.toHaveBeenCalled();
    await coordinator.flush('basic');
    expect(coordinator.read('basic')).toMatchObject({ state: 'clean', code: null, failureId: null });
    expect(draftNavigationBlockReason(coordinator.getSnapshot())).toBeNull();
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

    // Each write carries the revision acknowledged by the previous one and
    // acknowledges only the generation it actually sent.
    expect(save.mock.calls).toEqual([
      [{ title: '第一批' }, 3],
      [{ title: '第二批' }, 4],
    ]);
    expect(maximumActiveWrites).toBe(1);
    expect(coordinator.read<SectionValue>('basic')).toMatchObject({
      value: { title: '第二批' },
      generation: 2,
      savedGeneration: 2,
      state: 'clean',
    });
    expect(coordinator.getSnapshot().revision).toBe(5);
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
      signal,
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
      signal,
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
    const saveFailure = new WorkshopAuthoringApiError(422, 'ENTRY_CONTENT_INVALID', '请求已拒绝');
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
      signal,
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
      signal,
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
      signal,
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
      signal,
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
      signal,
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

  it('reports a committed Agent structural mutation whose mounted reload returns a stale revision', async () => {
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 3, value: { title: '旧标题' } }),
      save: async (_value, revision) => ({ revision, changed: false }),
    });

    const operation = coordinator.agentStructural({
      operation: 'validate_draft',
      sectionId: 'basic',
      expectedRevision: 3,
      signal,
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

  it.each(['http-status', 'request-failed', 'response-incompatible', 'bug'] as const)('keeps acknowledged structural results and attributes %s reload diagnostics to the failing section', async (reason) => {
    const failureId = '01890d57-02d8-7cc1-98a1-123456789aff';
    const raised = vi.fn();
    vi.stubGlobal('reportError', raised);
    const readFailure = reason === 'bug'
      ? new TypeError('private read detail')
      : new WorkshopDataError(reason, 'private read detail', reason === 'http-status' ? 503 : null, 'SERVICE_UNAVAILABLE', undefined, failureId);
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 4, value: { title: '已更新' } }),
      save: async (_value, revision) => ({ revision, changed: false }),
    });
    coordinator.register('readme', { revision: 3, value: { title: '保留说明' } }, {
      load: async () => { throw readFailure; },
      save: async (_value, revision) => ({ revision, changed: false }),
    });

    await expect(coordinator.agentStructural({
      operation: 'validate_draft',
      sectionId: 'basic',
      expectedRevision: 3,
      signal,
      mutate: async (revision) => ({ revision: revision + 1 }),
      reloadSectionIds: ['basic', 'readme'],
    })).rejects.toMatchObject({ code: 'DRAFT_RELOAD_REQUIRED', committed: true, cause: readFailure });

    expect(raised.mock.calls).toEqual(reason === 'bug' ? [[readFailure]] : []);
    expect(coordinator.getSnapshot()).toMatchObject({ revision: 4, blocked: true });
    expect(coordinator.read('basic')).toMatchObject({ code: null, failureId: null });
    expect(coordinator.read('basic').operation).toBeUndefined();
    expect(coordinator.read('readme')).toMatchObject({
      value: { title: "保留说明" },
      state: 'conflict',
      code: reason === 'bug' ? null : 'SERVICE_UNAVAILABLE',
      failureId: reason === 'bug' ? null : failureId,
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
      signal,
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
    expect(coordinator.read('basic').operation).toBeUndefined();
    expect(draftNavigationBlockReason(coordinator.getSnapshot())).toBeNull();
  });

  it('stops the rest of an upload if a stale section mounts during a write', async () => {
    const adapter = {
      load: async () => ({ revision: 4, value: { title: 'Updated' } }),
      save: async (_value: SectionValue, revision: number) => ({ revision, changed: false }),
    };
    const coordinator = coordinatorWith(adapter);
    const next = vi.fn(async (revision: number) => ({ revision: revision + 1 }));

    await expect(coordinator.structural('basic', 'attach_image', [
      async () => {
        coordinator.register('style:assets/a.css', { revision: 2, value: { title: 'Stale' } }, adapter);
        return { revision: 4 };
      },
      next,
    ])).rejects.toBeInstanceOf(DraftRevisionConflictError);

    expect(next).not.toHaveBeenCalled();
    expect(coordinator.getSnapshot()).toMatchObject({ blocked: true, revision: 4 });
  });

  it('rebases a late-mounted style on the confirmed deletions when the last response was lost', async () => {
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 4, value: { title: 'First deletion applied' } }),
      save: async (_value, revision) => ({ revision, changed: false }),
    });
    const style = 'style:assets/a.css';
    const loadStyle = vi.fn(async () => ({ revision: 4, value: 'a {}' }));
    const lost = new DraftMutationRequestError('Lost response', true);

    await expect(coordinator.structural('basic', 'delete_draft_asset', [
      async () => {
        coordinator.register(style, { revision: 3, value: 'a {}' }, {
          load: loadStyle,
          save: async (_value, revision) => ({ revision, changed: false }),
        });
        return { revision: 4 };
      },
      async () => {
        coordinator.update(style, 'a { color: red }');
        throw lost;
      },
    ], ({ sections }) => Object.keys(sections))).rejects.toBe(lost);

    expect(coordinator.getSnapshot()).toMatchObject({ blocked: false, revision: 4 });
    expect(coordinator.read('basic')).toMatchObject({ state: 'error', value: { title: 'First deletion applied' } });
    expect(loadStyle).toHaveBeenCalledOnce();
    expect(coordinator.read(style)).toMatchObject({ state: 'dirty', value: 'a { color: red }' });
  });

  it('blocks when an uncertain write advances beyond the last confirmed revision in a batch', async () => {
    const coordinator = coordinatorWith({
      load: async () => ({ revision: 5, value: { title: 'Another change' } }),
      save: async (_value, revision) => ({ revision, changed: false }),
    });
    const lost = new DraftMutationRequestError('Lost response', true);

    await expect(coordinator.structural('basic', 'attach_image', [
      async () => ({ revision: 4 }),
      async () => { throw lost; },
    ])).rejects.toMatchObject({ code: 'DRAFT_REVISION_CONFLICT', cause: lost });
    expect(coordinator.getSnapshot().blocked).toBe(true);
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
    expect(draftNavigationBlockReason(coordinator.getSnapshot())).not.toBeNull();
    await expect(coordinator.flush('basic')).rejects.toThrow(DraftRevisionConflictError);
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
    expect(draftNavigationBlockReason(coordinator.getSnapshot())).not.toBeNull();
  });

  it('accepts semantically equal JSON after a response loss changes object key order', async () => {
    type RelationValue = Readonly<{
      dependencies: Readonly<Record<string, string>>;
      conflicts: Readonly<Record<string, string>>;
    }>;
    const coordinator = new DraftMutationCoordinator({ draftId: 'draft-1', revision: 3 });
    const load = vi.fn(async () => ({
        revision: 4,
        value: {
          dependencies: { 'mod:alpha': '^1.0.0', 'mod:beta': '^2.0.0' },
          conflicts: {},
        },
    }));
    coordinator.register<RelationValue>('relations', {
      revision: 3,
      value: { dependencies: {}, conflicts: {} },
    }, {
      load,
      save: async () => {
        throw new DraftMutationRequestError('连接中断', true);
      },
    });
    coordinator.update<RelationValue>('relations', {
      dependencies: { 'mod:beta': '^2.0.0', 'mod:alpha': '^1.0.0' },
      conflicts: {},
    });

    await coordinator.flush('relations');

    expect(load).toHaveBeenCalledOnce();
    expect(coordinator.getSnapshot()).toMatchObject({ revision: 4, blocked: false });
    expect(coordinator.read<RelationValue>('relations')).toMatchObject({
      savedGeneration: 1,
      state: 'clean',
    });
  });

  it.each([
    ['the server still holds the acknowledged Draft', { revision: 3, value: { title: '旧标题' } }, 'draftsave.saveUnconfirmed'],
    ['a later revision holds different content', { revision: 4, value: { title: '其它内容' } }, 'draftsave.contentChanged'],
  ] as const)('names an unconfirmed save as a conflict when %s', async (_case, read, messageKey) => {
    const coordinator = coordinatorWith({
      load: async () => read,
      save: async () => {
        throw new DraftMutationRequestError('connection lost', true);
      },
    });
    coordinator.update('basic', { title: '新标题' });

    await expect(coordinator.flush('basic')).rejects.toThrow(DraftRevisionConflictError);

    expect(coordinator.getSnapshot()).toMatchObject({ revision: 3, blocked: true });
    expect(coordinator.read<SectionValue>('basic')).toMatchObject({
      value: { title: '新标题' },
      state: 'conflict',
      message: { messageKey },
    });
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

  it('keeps edits typed during a lost response on top of the committed outcome it adopts', async () => {
    type ReleaseValue = Readonly<{ notes: string; validation: string | null }>;
    const save = vi.fn(async (_value: ReleaseValue, revision: number) => ({ revision: revision + 1, changed: true }));
    const coordinator = new DraftMutationCoordinator({ draftId: 'draft-1', revision: 3 });
    coordinator.register<ReleaseValue>('release', {
      revision: 3,
      value: { notes: 'Original notes', validation: null },
    }, {
      load: async () => ({ revision: 3, value: { notes: 'Original notes', validation: 'run-1' } }),
      save,
    });

    await coordinator.structural<ReleaseValue>('release', 'validate_draft', async () => {
      coordinator.update<ReleaseValue>('release', { notes: 'Typed meanwhile', validation: null });
      throw new DraftMutationRequestError('connection lost', true, undefined, 'SERVICE_UNAVAILABLE');
    }, undefined, (read) => (read.value.validation === 'run-1' ? { revision: read.revision } : null));
    await coordinator.flush('release');

    expect(coordinator.getSnapshot()).toMatchObject({ blocked: false });
    expect(save).toHaveBeenCalledWith({ notes: 'Typed meanwhile', validation: 'run-1' }, 3);
  });

  it('acknowledges a committed structural mutation but blocks when its refresh fails', async () => {
    const coordinator = coordinatorWith({
      load: async () => {
        throw new WorkshopDataError('request-failed', "Couldn’t load");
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
});
