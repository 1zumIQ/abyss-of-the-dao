import { afterEach, describe, expect, it, vi } from 'vitest';
import * as z from 'zod';
import { createHostFailureReport, hostOperationLabel, WorkshopTavernHostError } from '@daoyuan/tavern-runtime/host-operations';
import { creatorFailureOf, describeCreatorError } from './diagnostics';
import { openingMemoryJsonSchema } from './host/memory-json';
import { OpeningStorageError } from './persistence/chat-draft';

afterEach(() => { document.body.replaceChildren(); });

describe('creator failure diagnostics', () => {
  it.each([[false, 'boolean'], [Infinity, 'Infinity']] as const)('coalesces the union failure for %s in a foreign Zod error with its trace and outcome', (value, received) => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const schema = z.object({ characterId: z.union([z.string(), z.number()]) });
    const issues = schema.safeParse({ characterId: value }).error!.issues;
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const tavern = frame.contentWindow as Window & typeof globalThis;
    // Construct the real Zod error on the Tavern realm's object prototype, without a local Error stack.
    const foreign = Reflect.construct(z.ZodError, [issues], tavern.Object);
    const failure = creatorFailureOf(foreign, 'The operation did not complete. Retry.', { operation: 'start-opening', outcome: 'opening-pending' });
    expect(failure.diagnostic).toContain(`ZodError: 1 issue(s): characterId: expected string | number, received ${received}`);
    expect(failure.diagnostic).toContain('Creator outcome: opening-pending');
    const trace = /^Diagnostic ID: ([0-9a-f]{32})\n/u.exec(failure.diagnostic)?.[1];
    expect(errors).toHaveBeenCalledWith(expect.stringContaining(`[trace=${trace}]`), foreign);
    errors.mockRestore();
  });

  it('keeps the deepest failing fields of recursive JSON unions', () => {
    class QuickReplySetLink { set = { name: 'Default' }; }
    const error = z.object({ reply: z.json() }).safeParse({ reply: { swipe_info: [new Date(), new QuickReplySetLink()] } }, { reportInput: true }).error;
    const report = describeCreatorError(error);
    expect(report).toContain('2 issue(s)');
    expect(report).toMatch(/reply\.swipe_info\[0\]: expected [^;]+, received Date/u);
    expect(report).toMatch(/reply\.swipe_info\[1\]: expected [^;]+, received QuickReplySetLink/u);
  });

  it('redacts prose and unknown keys while retaining array indices and safe field names', () => {
    const prose = '玩家输入的私密设定';
    const longKey = 'private'.repeat(8);
    const extra = 'secret-model-prompt';
    const schema = z.record(z.string(), z.record(z.string(), z.record(z.string(), z.strictObject({}))));
    const report = describeCreatorError(schema.safeParse({ [prose]: { [longKey]: { '12': { [extra]: true } } } }).error);
    expect(report).toContain('[<key>][<key>][<key>]: unrecognized_keys (1)');
    for (const secret of [prose, longKey, extra]) expect(report).not.toContain(secret);
  });

  it('keeps distinct type failures at redacted paths and lists identical ones once', () => {
    const schema = z.record(z.string(), z.union([z.string(), z.number()]));
    const report = describeCreatorError(schema.safeParse({ 'first note': false, 'second note': null, 'third note': true }, { reportInput: true }).error);
    expect(report).toBe('ZodError: 2 issue(s): [<key>]: expected string | number, received boolean; [<key>]: expected string | number, received null');
  });

  it.each([
    [['chat', 1, 'variables', 0, 'SecretHeroBackstory', 'name'], 'chat[1].variables[0][<key>][<key>]'],
    [['chatMetadata', 'private-model-prompt', 12, 'set'], 'chatMetadata[<key>][12][<key>]'],
    [['variables', 0, 'stat_data', 'model', 'name'], 'variables[0].stat_data[<key>][<key>]'],
    [['chat', 1, 'variables', '12', 'schema'], 'chat[1].variables[12].schema'],
    [['chat', 1, 'variables', '007', 'name'], 'chat[1].variables[<key>][<key>]'],
    [['chatMetadata', 'variables', '12'], 'chatMetadata.variables[<key>]'],
    [['variables', 0, 'stat_data', 'variables', '12', 1], 'variables[0].stat_data[<key>][<key>][1]'],
    [['variables', 0, 'initialized_lorebooks', 'name'], 'variables[0].initialized_lorebooks[<key>]'],
    [['chatMetadata', 'timedWorldInfo', 'sticky', 'data', 0, 'name'], 'chatMetadata.timedWorldInfo.sticky[<key>][0][<key>]'],
    [['chatMetadata', 'timedWorldInfo', 'cooldown', 'model'], 'chatMetadata.timedWorldInfo.cooldown[<key>]'],
  ] as const)('redacts dynamic field names in %j', (path, field) => {
    const error = new z.ZodError([{ code: 'custom', path: [...path], message: 'Private validation detail' }]);
    expect(describeCreatorError(error)).toBe(`ZodError: 1 issue(s): ${field}: custom`);
  });

  it('retains the issue for a discriminated union with no matching branch', () => {
    const schema = z.discriminatedUnion('kind', [z.object({ kind: z.literal('fixed') })]);
    const report = describeCreatorError(schema.safeParse({ kind: 'private-kind-value' }).error);
    expect(report).toContain('kind: Invalid discriminator');
    expect(report).not.toContain('private-kind-value');
  });

  it('accepts only a complete stock primitive type message when structured evidence is missing', () => {
    for (const message of [
      'Private note, received boolean', 'Invalid input: expected number, received boolean',
      'Invalid input: expected string, received Date', 'Invalid input: expected string, received boolean ',
      '无效输入：应为字符串，实际为布尔值',
    ]) {
      const error = new z.ZodError([{ code: 'invalid_type', expected: 'string', message, path: [] }]);
      expect(describeCreatorError(error)).toBe('ZodError: 1 issue(s): (root): expected string, received unknown');
    }
    const structured = new z.ZodError([{ code: 'invalid_type', expected: 'string', input: null, path: [],
      message: 'Invalid input: expected string, received boolean' }]);
    expect(describeCreatorError(structured)).toContain('expected string, received null');
  });

  it('bounds the number of distinct fields and the union depth', () => {
    const many = z.array(z.union([z.string(), z.number()])).safeParse(Array<unknown>(20).fill(null), { reportInput: true }).error;
    const report = describeCreatorError(many);
    expect(report).toContain('5+ issue(s)');
    expect(report).toContain('[4]: expected string | number, received null; ...');
    expect(report).not.toContain('[5]');

    let nested: unknown = { unreachable: new Date() };
    for (let i = 0; i < 20; i += 1) nested = [nested];
    const deep = describeCreatorError(z.json().safeParse(nested).error);
    expect(deep).toContain('+ issue(s)');
    expect(deep).not.toContain('unreachable');
  });

  it('excludes custom messages, literal options and private type or format names from the report', () => {
    const secret = 'SecretHeroBackstory';
    const message = `Private model instructions, received ${secret}`;
    const error = new z.ZodError([
      { code: 'custom', path: ['name'], message, params: { [Symbol('memory-json-diagnostic')]: message } },
      { code: 'invalid_value', path: ['kind'], values: [secret], message },
      { code: 'invalid_format', path: ['chatId'], format: secret, message },
      { code: 'invalid_type', path: ['avatar'], expected: 'string', message: `Invalid input: expected string, received ${secret}` },
    ]);
    for (const issue of error.issues) {
      Object.defineProperty(issue, 'message', { get() { throw new Error('Untrusted message accessed'); } });
    }
    const report = describeCreatorError(error);
    expect(report).toContain('name: custom');
    expect(report).toContain('kind: invalid_value');
    expect(report).toContain('chatId: invalid_format');
    expect(report).toContain('avatar: expected string, received unknown');
    expect(report).not.toContain(secret);
    expect(report).not.toContain('Private model instructions');
  });

  it('retains the memory decoder’s controlled summary after the host labels an issue', () => {
    const cycle = {}; Object.assign(cycle, { data: cycle });
    let deep: unknown = null;
    for (let i = 0; i < 65; i += 1) deep = [deep];
    const fail = () => { throw new Error('private-extension-setting'); };
    class PrivateFixtureType { toJSON() { return fail(); } }
    class PrivateGetterType { get toJSON() { return fail(); } }
    for (const [value, detail] of [
      [new Date(NaN), 'expected valid Date, received Invalid Date'], [new Map(), 'expected JSON value, received Map'],
      [cycle, 'Cyclic structure is not valid JSON'], [deep, 'Maximum JSON nesting depth exceeded'],
      [new PrivateFixtureType(), 'toJSON() threw on object'], [{ get name() { return fail(); } }, 'Property getter threw on object'],
      [new PrivateGetterType(), 'Could not read properties of object'],
    ] as const) {
      const issues = openingMemoryJsonSchema.safeParse(value).error!.issues;
      const error = new z.ZodError(issues.map((issue) => ({ ...issue, path: ['chatMetadata', ...issue.path], message: 'private-extension-setting' })));
      const report = describeCreatorError(error);
      expect(report).toContain(detail);
      expect(report).not.toContain('private-extension-setting');
      expect(report).not.toContain('PrivateFixtureType');
    }
  });

  it('keeps errors raised in the Tavern window realm, including their causes', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const tavern = frame.contentWindow as Window & typeof globalThis;
    const denied = new tavern.DOMException('Storage access denied', 'SecurityError');
    const helper = new tavern.Error('Helper rejected the write', { cause: denied });
    expect(helper instanceof Error).toBe(false);

    const storage = creatorFailureOf(new OpeningStorageError('unavailable', 'Could not reset the current chat draft.', { cause: helper }),
      'The operation did not complete. Retry.', { operation: 'reset-draft', outcome: 'draft-unchanged' });
    expect(storage.diagnostic).toContain('cause.1: Error: Helper rejected the write');
    expect(storage.diagnostic).toContain('cause.2: SecurityError: Storage access denied');

    const direct = creatorFailureOf(helper, 'The operation did not complete. Retry.', { operation: 'edit-draft', outcome: 'draft-unchanged' });
    expect(direct.diagnostic).toContain('error: Error: Helper rejected the write');
    expect(errors).toHaveBeenCalledWith(expect.stringContaining('edit-draft failed'), helper);
  });

  it('logs an unreported failure once with the trace its diagnostic shows', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new Error('Unexpected creator state');
    const first = creatorFailureOf(error, 'The operation did not complete. Retry.', { operation: 'edit-draft', outcome: 'draft-unchanged' });
    const again = creatorFailureOf(error, 'The operation did not complete. Retry.', { operation: 'edit-draft', outcome: 'draft-unchanged' });
    const trace = /\[trace=([0-9a-f]{32})\]/u.exec(String(errors.mock.calls[0]?.[0]))?.[1];
    expect(errors).toHaveBeenCalledOnce();
    expect(first.diagnostic).toContain(`Diagnostic ID: ${trace}`);
    expect(again.diagnostic).toContain(`Diagnostic ID: ${trace}`);
    errors.mockRestore();
  });

  /** The Workshop controller's reporter on the Tavern page: another bundle, so a boundary to fake. */
  function installControllerReporter() {
    const key = Symbol.for('daoyuan.workshop.tavern.sentry-reporter.v1');
    const reports: { operation: string; error: unknown; actionId?: string; diagnostics?: Record<string, unknown> }[] = [];
    Reflect.set(globalThis, key, (operation: string, error: unknown, actionId?: string, diagnostics?: Record<string, unknown>) => {
      reports.push({ operation, error, ...(actionId === undefined ? {} : { actionId }), ...(diagnostics === undefined ? {} : { diagnostics }) });
    });
    return { reports, [Symbol.dispose]: () => { Reflect.deleteProperty(globalThis, key); } };
  }

  it('hands a defect to the Workshop controller under the failure ID its panel shows', () => {
    using controller = installControllerReporter();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new Error('Unexpected creator state');
    const failure = creatorFailureOf(error, 'The operation did not complete. Retry.', { operation: 'edit-draft', outcome: 'draft-unchanged' });
    expect(failure.failureId).toMatch(/^[0-9a-f]{32}$/u);
    expect(failure.diagnostic).toContain(`Diagnostic ID: ${failure.failureId}`);
    expect(controller.reports).toEqual([expect.objectContaining({
      operation: 'character creator edit-draft',
      error,
      diagnostics: expect.objectContaining({ failureId: failure.failureId, creatorBuildId: 'unavailable' }),
    })]);
    errors.mockRestore();
  });

  it('copies the operation and reason the controller reports for a failure it did not classify itself', () => {
    using controller = installControllerReporter();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const invalid = z.object({ chatId: z.string() }).safeParse({ chatId: 1 }).error!;
    const timeout = new Error('Chat read failed', { cause: new WorkshopTavernHostError('host-operation-timeout', 'timed out') });
    for (const [error, reason] of [[invalid, 'schema-invalid'], [timeout, 'host-operation-timeout'], [new Error('defect'), 'unexpected-error']] as const) {
      const failure = creatorFailureOf(error, 'The operation did not complete. Retry.', { operation: 'start-opening', outcome: 'chat-unchanged' });
      const { operation, error: reported } = controller.reports.at(-1)!;
      expect(createHostFailureReport({ operation, traceId: failure.failureId!, error: reported }).reason).toBe(reason);
      expect(failure.reason).toBe(reason);
      expect(failure.diagnostic).toContain(`Operation: ${hostOperationLabel(operation)}\nReason: ${reason}\n`);
    }
    errors.mockRestore();
  });

  it('keeps an expected outcome local and without a failure ID', () => {
    using controller = installControllerReporter();
    const failure = creatorFailureOf(new OpeningStorageError('conflict', 'Another window changed this draft. Preserve your edits and reload.'),
      'The operation did not complete. Retry.', { operation: 'save-draft', outcome: 'draft-not-saved' });
    expect(failure.failureId).toBeUndefined();
    expect(controller.reports).toEqual([]);
  });

  it('states the build identity, which only a built creator knows', () => {
    const failure = creatorFailureOf(new OpeningStorageError('unavailable', 'The browser did not allow saving this chat draft. Export a backup first.'), 'The operation did not complete. Retry.', { operation: 'save-draft', outcome: 'draft-not-saved' });
    expect(failure.diagnostic).toContain('Release: unavailable');
    expect(failure.diagnostic).toContain('build.workshopOrigin: unavailable');
  });
});
