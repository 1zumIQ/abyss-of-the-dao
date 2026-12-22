import { describe, expect, it } from 'vitest';

import { presentWorkshopTavernActionError } from './tavern-action-error';
import {
  WorkshopTavernBridgeActionError,
  WorkshopTavernBridgeTransportError,
  WorkshopTavernSessionTerminatedError,
} from './errors';
import {
  formatWorkshopLocalPreviewFailureDetails,
  shouldReportWorkshopTavernActionError,
  workshopTavernStateChange,
} from './tavern-diagnostics';

describe('Tavern action failure presentation', () => {
  // The presenter's catalog is private to it, so wording is checked only where it is the behaviour: an
  // interpolated limit, or a sentence a locale must carry. Which outcome a failure leaves is its code.
  const confirmationTimeout = new WorkshopTavernBridgeActionError('partial-apply', true, {
    stage: 'apply-write', field: 'worldbook', reason: 'host-operation-timeout',
  });

  it('leaves a timed-out save confirmation as a possibly partial write', () => {
    expect(workshopTavernStateChange(confirmationTimeout)).toBe('possibly-partial');
  });

  it.each([
    { locale: 'en' as const, blocked: /another save is blocked until it ends/u },
    { locale: 'zh' as const, blocked: /阻止.*再次保存/u },
  ])('says in $locale that another save waits for a timed-out one', ({ locale, blocked }) => {
    expect(presentWorkshopTavernActionError('apply', confirmationTimeout, locale)).toMatch(blocked);
  });

  it('asks the user to verify a submitted deletion when its readback times out', () => {
    const timeout = new WorkshopTavernBridgeActionError('partial-apply', true, confirmationTimeout.diagnostic, undefined, {
      hostRead: {
        status: 'timed-out', operation: 'readWorkshopWorldbookSnapshot', elapsedMs: 30000,
        deadlineMs: 30000, requests: null, omittedRequestCount: 0,
      },
      persistence: {
        status: 'recorded', completion: 'unknown', confirmedWriteCount: 0, omittedWriteCount: 0,
        writes: [{ target: 'worldbook-deletion', outcome: 'unknown', elapsedMs: 30000 }],
      },
    });
    const message = presentWorkshopTavernActionError('apply-maintenance', timeout);
    expect(message).toContain('Reopen Workshop and read the character to verify before applying again');
    expect(message).not.toContain('another save is blocked');
  });

  it.each([
    { locale: 'en' as const, limit: '6291456 Unicode code points', present: ['Character Regex replacement'], absent: /MiB/u },
    { locale: 'zh' as const, limit: '6291456 个 Unicode 码点', present: ['读取角色失败'], absent: /failed|Diagnostic|MiB/u },
  ])('reports an observed-text limit in Unicode code points without exposing content in $locale', ({ locale, limit, present, absent }) => {
    const message = presentWorkshopTavernActionError('capture',
      new WorkshopTavernBridgeActionError('host-incompatible', false, {
        stage: 'content-projection',
        field: 'character-regex.replace-string',
        reason: 'size-limit-exceeded',
      }), locale);

    expect(message).toContain(limit);
    for (const text of present) expect(message).toContain(text);
    expect(message).not.toMatch(absent);
  });

  it.each([
    ['worldbook-entry', 'schema-invalid'],
    ['worldbook-entry', 'worldbook-entry-invalid'],
    ['character-regex.find-regex', 'schema-invalid'],
    ['character-scripts', 'schema-invalid'],
  ] as const)('attributes unusable stored %s (%s) to a third party', (field, reason) => {
    const failure = new WorkshopTavernBridgeActionError('host-incompatible', false, {
      stage: 'content-projection', field, reason,
    });

    const english = presentWorkshopTavernActionError('capture', failure);
    expect(english).toMatch(/faulty third-party entry/);
    expect(english).toMatch(/did not come from DaoYuan Workshop or the Wiki/);
    expect(english).not.toContain('cannot be read safely');

    const chinese = presentWorkshopTavernActionError('capture', failure, 'zh');
    expect(chinese).toContain('第三方写入的错误条目');
    expect(chinese).toContain('并非来自道渊工坊或 Wiki');
  });

  it.each([
    ['host-operation-timeout', /did not finish reading/],
    ['host-request-failed', /did not finish reading/],
    ['character-changed', /character changed while reading/],
    ['unexpected-error', /unexpected error/],
    ['source-worldbook-ledger-mismatch', /edited outside Workshop/],
  ] as const)('explains a %s read failure without blaming the data', (reason, message) => {
    const text = presentWorkshopTavernActionError(
      'capture',
      new WorkshopTavernBridgeActionError('host-incompatible', false, {
        stage: 'content-projection', field: 'worldbook-entry', reason,
      }),
    );

    expect(text).toMatch(message);
    expect(text).not.toContain('cannot be read safely');
    expect(text).not.toMatch(/third-party/);
  });

  it.each([
    [{ stage: 'content-projection', field: 'worldbook-entry', reason: 'worldbook-response-invalid' }],
    [{ stage: 'content-projection', field: 'character-regex', reason: 'character-response-invalid' }],
    [{ stage: 'content-projection', field: 'worldbook-bindings', reason: 'schema-invalid' }],
    [{ stage: 'ownership-scan', field: 'worldbook-control-entry', reason: 'schema-invalid' }],
    [{ stage: 'content-projection', field: 'character-regex.find-regex', reason: 'size-limit-exceeded' }],
  ] as const)('does not attribute other failures to a third party: %o', (diagnostic) => {
    const message = presentWorkshopTavernActionError(
      'capture',
      new WorkshopTavernBridgeActionError('host-incompatible', false, diagnostic),
    );

    expect(message).not.toMatch(/third-party/);
  });

  // #1406
  it.each([
    ['en', 'Settings › Migration › Repair'],
    ['zh', '设置 › 迁移 › 修复'],
  ] as const)('sends a damaged Workshop worldbook to the check that names it in %s', (locale, check) => {
    const present = (stage: 'ownership-scan' | 'content-projection') => presentWorkshopTavernActionError('capture',
      new WorkshopTavernBridgeActionError('host-incompatible', false, {
        stage, field: 'worldbook-control-entry', reason: 'worldbook-response-invalid',
      }), locale);

    expect(present('ownership-scan')).toContain(check);
    expect(present('content-projection')).not.toContain(check);
  });

  it('distinguishes snapshot capacity from an individual text limit', () => {
    const message = presentWorkshopTavernActionError('capture', new WorkshopTavernBridgeActionError(
      'host-incompatible', false,
      { stage: 'snapshot-encoding', field: 'snapshot', reason: 'size-limit-exceeded' },
    ));
    expect(message).toContain("read capacity limit");
    expect(message).not.toContain('UTF-16');
  });

  it('explains failed runtime security verification without blaming content', () => {
    const message = presentWorkshopTavernActionError('prepare',
      new WorkshopTavernBridgeActionError('host-incompatible', false, {
        stage: 'artifact-verification', field: 'registry-snapshot',
      }));
    expect(message).toContain("runtime could not complete security verification");
    expect(message).toContain("Nothing was applied");
    expect(message).toMatch(/retry/i);
  });

  it('distinguishes a confirmed pre-write failure from a possibly partial write', () => {
    const before = presentWorkshopTavernActionError('apply', new WorkshopTavernBridgeActionError('write-failed', false, { stage: 'apply-preflight', field: 'regexes' }));
    expect(before).toContain("was not modified");
    expect(before).not.toContain("changed partially");
    const partial = presentWorkshopTavernActionError('apply', new WorkshopTavernBridgeActionError('write-failed', true, { stage: 'apply-write', field: 'regexes' }));
    expect(partial).toContain("may have changed partially");
    expect(partial).not.toContain("was not modified");
  });

  it('keeps invalid content and unreadable Tavern data distinct', () => {
    expect(presentWorkshopTavernActionError('prepare',
      new WorkshopTavernBridgeActionError('verification-failed', false, {
        stage: 'artifact-verification', field: 'artifacts',
      }))).toContain("Installation content or plan failed validation");
    expect(presentWorkshopTavernActionError('capture',
      new WorkshopTavernBridgeActionError('host-incompatible', false, {
        stage: 'content-projection',
      }))).toContain("Tavern data cannot be read safely");
  });

  it('still reports validation faults and failures after writing', () => {
    const errors = [
      new WorkshopTavernBridgeActionError('verification-failed', false, {
        stage: 'artifact-verification', field: 'artifacts', reason: 'artifact-invalid',
      }),
      new WorkshopTavernBridgeActionError('partial-apply', true, {
        stage: 'apply-final-verification', field: 'snapshot', reason: 'size-limit-exceeded',
      }),
      new WorkshopTavernBridgeActionError('verification-failed', true, {
        stage: 'target-materialization', field: 'snapshot', reason: 'size-limit-exceeded',
      }),
    ];
    for (const error of errors) expect(shouldReportWorkshopTavernActionError(error)).toBe(true);
  });

  it.each([['unexpected-error' as const], [undefined]])('does not claim later local changes when final verification reason is %s', (reason) => {
    const diagnostic = { stage: 'apply-final-verification' as const, field: 'snapshot' as const, ...(reason === undefined ? {} : { reason }) };
    const message = presentWorkshopTavernActionError('apply',
      new WorkshopTavernBridgeActionError('partial-apply', true, diagnostic));
    expect(message).toContain("Content was written");
    expect(message).toContain("could not confirm that local state matches the installation target");
    expect(message).not.toMatch(/subsequent|later local change/i);
    expect(message).not.toContain("Writing failed partway through");
    const chinese = presentWorkshopTavernActionError('apply',
      new WorkshopTavernBridgeActionError('partial-apply', true, diagnostic), 'zh');
    expect(chinese).toContain('未能确认本地状态与安装目标一致');
    expect(chinese).not.toContain('随后有变化');
  });

  it('does not claim later changes when the final readback itself failed', () => {
    const message = presentWorkshopTavernActionError('apply',
      new WorkshopTavernBridgeActionError('partial-apply', true, {
        stage: 'apply-final-verification', field: 'snapshot', reason: 'host-request-failed',
      }));
    expect(message).toContain("Content was written");
    expect(message).toContain("final verification did not finish");
    expect(message).not.toContain("subsequent local changes");
  });

  it.each(['en', 'zh'] as const)('names the rejected materialization check and its entry in %s', (locale) => {
    const diagnostic = {
      stage: 'target-materialization' as const,
      field: 'regexes' as const,
      packageId: 'dlc:publisher.package',
      entryId: 'entry_regex',
    };
    const present = (reason: 'preserved-regex-unavailable' | 'regex-id-allocation-exhausted') => (
      presentWorkshopTavernActionError('prepare',
        new WorkshopTavernBridgeActionError('verification-failed', false, { ...diagnostic, reason }), locale)
    );
    const preserved = present('preserved-regex-unavailable');
    const exhausted = present('regex-id-allocation-exhausted');
    expect(preserved).not.toBe(exhausted);
    for (const message of [preserved, exhausted]) {
      expect(message).toContain('dlc:publisher.package');
      expect(message).toContain('entry_regex');
    }
    expect(preserved).toContain(locale === 'en' ? 'Regex to keep is missing' : '缺少要保留的 Regex');
  });

  it('separates a final readback mismatch from a readback that never compared', () => {
    const present = (reason: 'readback-mismatch' | 'readback-unreadable' | 'session-closed') => (
      presentWorkshopTavernActionError('apply', new WorkshopTavernBridgeActionError('partial-apply', true, {
        stage: 'apply-final-verification', field: 'primary-worldbooks', reason,
      }))
    );
    // The readback proved the saved state differs, so nothing calls it written but unverified.
    expect(present('readback-mismatch')).toContain('saved state differs from the installation target');
    expect(present('readback-mismatch')).toMatch(/partial change/i);
    expect(present('readback-mismatch')).not.toMatch(/could not confirm|subsequent|later local change/i);
    expect(present('readback-mismatch')).toContain('Character main worldbook entries');
    expect(present('readback-unreadable')).toContain('final verification did not finish');
    expect(present('session-closed')).toContain('session closed during verification');
  });

  it('does not call an unconfirmed binding save a settings structure error', () => {
    const present = (reason: 'readback-mismatch' | 'settings-response-invalid') => (
      presentWorkshopTavernActionError('apply', new WorkshopTavernBridgeActionError('partial-apply', true, {
        stage: 'apply-write', field: 'worldbook-bindings', reason,
      }))
    );
    const unsaved = present('readback-mismatch');
    expect(unsaved).toContain('Writing failed partway through');
    expect(unsaved).toContain('Character worldbook bindings');
    expect(unsaved).toContain('differs from the installation target');
    expect(unsaved).not.toContain('settings structure');
    expect(present('settings-response-invalid')).toContain('Invalid Tavern settings structure');
  });

  it('keeps the midway-failure wording for partial writes outside final verification', () => {
    const message = presentWorkshopTavernActionError('apply',
      new WorkshopTavernBridgeActionError('partial-apply', true, {
        stage: 'apply-write', field: 'regexes',
      }));
    expect(message).toContain("Writing failed partway through");
    expect(message).not.toContain("Content was written");
  });

  it.each([
    ['apply', new WorkshopTavernSessionTerminatedError({ interruptedOperation: 'apply' }), 'unknown', /may have been partially applied/i],
    ['prepare', new WorkshopTavernSessionTerminatedError({ interruptedOperation: 'prepare' }), 'not-modified', /session ended\. Reopen Workshop/i],
    ['apply', new WorkshopTavernBridgeActionError('apply-outcome-unknown', true), 'unknown', /may have been partially applied/i],
    ['apply', new WorkshopTavernBridgeActionError('write-failed', false, { stage: 'apply-preflight' }), 'not-modified', /not modified/i],
    ['apply', new WorkshopTavernBridgeActionError('partial-apply', true, { stage: 'apply-write', field: 'worldbook' }), 'possibly-partial', /changed partially/i],
    ['apply', new WorkshopTavernBridgeActionError('partial-apply', true, {
      stage: 'apply-final-verification', field: 'worldbook', reason: 'readback-unreadable',
    }), 'written-unverified', /written, but final verification did not finish/i],
    ['apply', new WorkshopTavernBridgeActionError('partial-apply', true, {
      stage: 'apply-final-verification', field: 'worldbook', reason: 'readback-mismatch',
    }, undefined, {
      persistence: {
        status: 'recorded',
        completion: 'confirmed',
        confirmedWriteCount: 2,
        writes: [
          { target: 'character-regexes', outcome: 'confirmed', elapsedMs: 3 },
          { target: 'managed-worldbook', outcome: 'confirmed', elapsedMs: 3 },
        ],
        omittedWriteCount: 0,
      },
      verification: { status: 'mismatch', slot: 'managed-worldbook' },
    }), 'partially-written', /saved state differs from the installation target/i],
    ['apply', new WorkshopTavernBridgeTransportError('apply', 'not-delivered'), 'not-modified', /did not finish/i],
  ] as const)('keeps the %s guidance and copied outcome %#', (action, error, outcome, guidance) => {
    expect(workshopTavernStateChange(error)).toBe(outcome);
    expect(presentWorkshopTavernActionError(action, error)).toMatch(guidance);
    expect(formatWorkshopLocalPreviewFailureDetails([{ code: 'fixture', tavernChange: outcome }]))
      .toContain(`Tavern change: ${outcome}`);
  });
});

// #1295: a retry repeats these refusals until the user changes Tavern.
describe('Tavern local-state refusal guidance', () => {
  const refusal = (reason: 'character-scripts-namesake' | 'character-regexes-unsynchronized', partial = false) => (
    new WorkshopTavernBridgeActionError(partial ? 'partial-apply' : 'write-failed', partial, {
      stage: partial ? 'apply-write' : 'apply-preflight',
      field: reason === 'character-scripts-namesake' ? 'character-scripts' : 'character-regex',
      reason,
    })
  );

  it.each([
    { reason: 'character-scripts-namesake', locale: 'en', change: 'Update Tavern Helper or rename one of the characters' },
    { reason: 'character-scripts-namesake', locale: 'zh', change: '请更新 Tavern Helper 或重命名其中一个角色' },
    { reason: 'character-regexes-unsynchronized', locale: 'en', change: 'Save the character or reload Tavern' },
    { reason: 'character-regexes-unsynchronized', locale: 'zh', change: '请保存角色或刷新酒馆' },
  ] as const)('names the change that ends a $reason refusal in $locale instead of a retry', ({ reason, locale, change }) => {
    const message = presentWorkshopTavernActionError('apply', refusal(reason), locale);
    expect(message).toContain(change);
    expect(message).not.toMatch(/retry|重试/u);
    expect(workshopTavernStateChange(refusal(reason))).toBe('not-modified');
  });

  it.each(['character-scripts-namesake', 'character-regexes-unsynchronized'] as const)(
    'reports a %s refusal only after a write', (reason) => {
      expect(shouldReportWorkshopTavernActionError(refusal(reason))).toBe(false);
      expect(shouldReportWorkshopTavernActionError(refusal(reason, true))).toBe(true);
    },
  );
});

// #1287: a host before v13 does not say whether a settings save was pending,
// unknown or superseded; only a Tavern reload ends an unknown one.
describe('Tavern binding refusal guidance', () => {
  const binding = { stage: 'apply-write', field: 'worldbook-bindings', reason: 'conflict-target-changed' } as const;
  const afterWrites = new WorkshopTavernBridgeActionError('partial-apply', true, binding, 'action_binding_refused_01', {
    persistence: {
      status: 'recorded',
      completion: 'partial-unknown',
      confirmedWriteCount: 1,
      writes: [
        { target: 'character-regexes', outcome: 'confirmed', elapsedMs: 6935 },
        { target: 'managed-worldbook', outcome: 'unknown', elapsedMs: 11826 },
        { target: 'character-binding', outcome: 'conflict-not-applied', elapsedMs: 7114 },
      ],
      omittedWriteCount: 0,
    },
    verification: { status: 'not-reached' },
  });
  const alone = new WorkshopTavernBridgeActionError('stale', false, binding);

  it.each([
    { locale: 'en', reload: 'reload Tavern', notWritten: 'binding was not written' },
    { locale: 'zh', reload: '刷新酒馆', notWritten: '绑定未写入' },
  ] as const)('asks for a Tavern reload when a refused binding repeats in $locale', ({ locale, reload, notWritten }) => {
    const partial = presentWorkshopTavernActionError('apply', afterWrites, locale);
    expect(partial).toContain(reload);
    expect(partial).toContain(locale === 'en' ? '1 of 3 writes confirmed' : '3 次写入中已确认 1 次');
    const retried = presentWorkshopTavernActionError('apply', alone, locale);
    expect(retried).toContain(notWritten);
    expect(retried).toContain(reload);
  });

  const named = (
    origin: 'settings-save-pending' | 'settings-save-indeterminate' | 'character-changed',
    checkpoint: 'settings-admission' | 'binding-pre-setter' = 'settings-admission',
  ) => new WorkshopTavernBridgeActionError('partial-apply', true, binding, 'action_binding_refused_01', {
    ...afterWrites.evidence,
    conflict: { status: 'recorded', origin, checkpoint },
  });

  it.each([
    { locale: 'en', reload: /reload Tavern/iu, wait: /wait until Tavern finishes saving/iu },
    { locale: 'zh', reload: /刷新酒馆/u, wait: /等待酒馆保存完成/u },
  ] as const)('tells a pending save from an unconfirmed one by the host\'s named guard in $locale', ({ locale, reload, wait }) => {
    // Waiting ends a pending save; only a reload ends one whose outcome is unknown.
    const pending = presentWorkshopTavernActionError('apply', named('settings-save-pending'), locale);
    expect(pending).toMatch(wait);
    expect(pending).not.toMatch(reload);
    const unconfirmed = presentWorkshopTavernActionError('apply', named('settings-save-indeterminate'), locale);
    expect(unconfirmed).toMatch(reload);
    expect(unconfirmed).not.toMatch(wait);
    // A guard that names neither keeps the guidance of its write outcome.
    const changed = presentWorkshopTavernActionError('apply', named('character-changed', 'binding-pre-setter'), locale);
    expect(changed).not.toMatch(reload);
    expect(changed).not.toMatch(wait);
  });

  it.each([
    { locale: 'en', reload: /reload Tavern/iu, wait: /wait until Tavern finishes saving/iu },
    { locale: 'zh', reload: /刷新酒馆/u, wait: /等待酒馆保存完成/u },
  ] as const)('keeps the named guidance when a refusal wrote nothing, as in a repair, in $locale', ({ locale, reload, wait }) => {
    const firstWrite = (origin: 'settings-save-pending' | 'settings-save-indeterminate') => (
      new WorkshopTavernBridgeActionError('stale', false, binding, 'action_repair_refused_01', {
        persistence: {
          status: 'recorded', completion: 'not-submitted', confirmedWriteCount: 0, omittedWriteCount: 0,
          writes: [{ target: 'character-binding', outcome: 'conflict-not-applied', elapsedMs: 1 }],
        },
        conflict: { status: 'recorded', origin, checkpoint: 'settings-admission' },
      })
    );
    for (const action of ['apply-maintenance', 'apply'] as const) {
      const pending = presentWorkshopTavernActionError(action, firstWrite('settings-save-pending'), locale);
      expect(pending).toMatch(wait);
      expect(pending).not.toMatch(reload);
      const unconfirmed = presentWorkshopTavernActionError(action, firstWrite('settings-save-indeterminate'), locale);
      expect(unconfirmed).toMatch(reload);
      expect(unconfirmed).not.toMatch(wait);
    }
  });

  it.each([
    { locale: 'en', reload: /reload Tavern/iu, notWritten: /nothing was written|was not written/iu },
    { locale: 'zh', reload: /刷新酒馆/u, notWritten: /未写入/u },
  ] as const)('never calls a write refused after its submission unwritten in $locale', ({ locale, reload, notWritten }) => {
    // The binding was read back; then a settings request it overlapped lost its response.
    const afterReadback = new WorkshopTavernBridgeActionError('stale', false, binding, 'action_repair_receipt_01', {
      persistence: {
        status: 'recorded', completion: 'not-submitted', confirmedWriteCount: 0, omittedWriteCount: 0,
        writes: [{ target: 'character-binding', outcome: 'conflict-not-applied', elapsedMs: 1 }],
      },
      conflict: { status: 'recorded', origin: 'settings-save-indeterminate', checkpoint: 'settings-receipt' },
    });
    expect(workshopTavernStateChange(afterReadback)).toBe('unknown');
    for (const action of ['apply-maintenance', 'apply'] as const) {
      const message = presentWorkshopTavernActionError(action, afterReadback, locale);
      expect(message).toMatch(reload);
      expect(message).not.toMatch(notWritten);
    }
  });

  it.each(['en', 'zh'] as const)('never says a competing tab saved settings in %s', (locale) => {
    // A superseded claim proves only that another tab claimed the write.
    const superseded = presentWorkshopTavernActionError('apply', new WorkshopTavernBridgeActionError('stale', false, binding, undefined, {
      conflict: { status: 'recorded', origin: 'write-claim-superseded', checkpoint: 'binding-claim' },
    }), locale);
    expect(superseded).toMatch(locale === 'en' ? /another Workshop tab tried/iu : /另一个工坊标签页同时尝试/u);
    expect(superseded).not.toMatch(locale === 'en' ? /tab (?:wrote|saved)/iu : /已先写入/u);
  });
});

describe('Tavern write completion from host v8 evidence', () => {
  const write = (target: 'character-regexes' | 'managed-worldbook', outcome: 'confirmed' | 'conflict-not-applied' | 'unknown') => (
    { target, outcome, elapsedMs: 3 }
  );
  const failure = (
    completion: 'partial-confirmed' | 'partial-unknown' | 'unknown',
    writes: ReturnType<typeof write>[],
  ) => new WorkshopTavernBridgeActionError('partial-apply', true, { stage: 'apply-write', field: 'worldbook' },
    'action_0123456789', { persistence: {
      status: 'recorded',
      completion,
      confirmedWriteCount: writes.filter(({ outcome }) => outcome === 'confirmed').length,
      writes,
      omittedWriteCount: 0,
    } });
  const partialConfirmed = failure('partial-confirmed', [write('character-regexes', 'confirmed'), write('managed-worldbook', 'conflict-not-applied')]);
  const partialUnknown = failure('partial-unknown', [write('character-regexes', 'confirmed'), write('managed-worldbook', 'unknown')]);
  const unknown = failure('unknown', [write('managed-worldbook', 'unknown')]);

  it('reports a known partial change as partial, not unknown', () => {
    expect(workshopTavernStateChange(partialConfirmed)).toBe('partially-written');
    const message = presentWorkshopTavernActionError('apply', partialConfirmed);
    expect(message).toContain('1 of 2 writes confirmed');
    expect(message).toContain('(Workshop worldbook) was not applied');
    expect(message).toMatch(/partial change/i);
    expect(message).not.toMatch(/unknown/i);
  });

  it('reports confirmed writes that stopped before the rest were submitted as partial', () => {
    const stopped = failure('partial-confirmed', [write('character-regexes', 'confirmed')]);
    expect(workshopTavernStateChange(stopped)).toBe('partially-written');
    const message = presentWorkshopTavernActionError('apply', stopped);
    expect(message).toContain('confirmed all submitted writes (1)');
    expect(message).toContain('never submitted');
    expect(message).not.toMatch(/failed write|unknown/i);
    expect(presentWorkshopTavernActionError('apply', stopped, 'zh')).toContain('其余未提交');
  });

  it('never treats a write set that stopped before final verification as complete', () => {
    const stopped = new WorkshopTavernBridgeActionError('partial-apply', true, { stage: 'apply-write' }, undefined, {
      persistence: {
        status: 'recorded',
        completion: 'confirmed',
        confirmedWriteCount: 1,
        writes: [write('character-regexes', 'confirmed')],
        omittedWriteCount: 0,
      },
      verification: { status: 'not-reached' },
    });
    expect(workshopTavernStateChange(stopped)).toBe('possibly-partial');
  });

  it('never presents an unknown completion as safe to retry', () => {
    expect(workshopTavernStateChange(partialUnknown)).toBe('possibly-partial');
    expect(workshopTavernStateChange(unknown)).toBe('unknown');
    for (const error of [partialUnknown, unknown]) {
      const message = presentWorkshopTavernActionError('apply', error);
      expect(message).toMatch(/is unknown/i);
      expect(message).toMatch(/verify before applying again/i);
      expect(message).not.toMatch(/^.*\bRetry\b/u);
    }
    expect(presentWorkshopTavernActionError('apply', partialUnknown)).toContain('1 of 2 writes confirmed');
  });

  /** A current host acknowledges Worldbook saves, then its final comparison of the slot differs. */
  const finalMismatch = (completion: 'unknown' | 'partial-unknown' | 'confirmed', writes: ReturnType<typeof write>[]) => (
    new WorkshopTavernBridgeActionError('partial-apply', true, {
      stage: 'apply-final-verification', field: 'worldbook', reason: 'readback-mismatch',
    }, 'action_0123456789', {
      persistence: {
        status: 'recorded',
        completion,
        confirmedWriteCount: writes.filter(({ outcome }) => outcome === 'confirmed').length,
        writes,
        omittedWriteCount: 0,
      },
      verification: { status: 'mismatch', slot: 'managed-worldbook' },
    })
  );

  it.each([
    { completion: 'unknown' as const, writes: [write('managed-worldbook', 'unknown')], outcome: 'unknown' },
    {
      completion: 'partial-unknown' as const,
      writes: [write('character-regexes', 'confirmed'), write('managed-worldbook', 'unknown')],
      outcome: 'possibly-partial',
    },
    {
      completion: 'confirmed' as const,
      writes: [write('character-regexes', 'confirmed'), write('managed-worldbook', 'confirmed')],
      outcome: 'partially-written',
    },
  ])('copies a $completion write completion after a final mismatch as $outcome', ({ completion, writes, outcome }) => {
    const error = finalMismatch(completion, writes);
    expect(workshopTavernStateChange(error)).toBe(outcome);
    const report = formatWorkshopLocalPreviewFailureDetails([{
      code: 'partial-apply', tavernChange: workshopTavernStateChange(error), hostEvidence: error.evidence,
    }]);
    expect(report).toContain(`Tavern change: ${outcome}`);
    expect(report).toContain(`Tavern write completion: ${completion}`);
    expect(report).toContain('Tavern final verification: mismatch, slot managed-worldbook');
  });

  it('never says an acknowledged but unconfirmed save was written', () => {
    const error = finalMismatch('unknown', [write('managed-worldbook', 'unknown')]);
    const message = presentWorkshopTavernActionError('apply', error);
    expect(message).toContain('0 of 1 writes confirmed');
    expect(message).toMatch(/is unknown/i);
    expect(message).not.toMatch(/Content was written|partial change/i);
    // The mismatched slot and its comparison stay visible.
    expect(message).toContain('field: Worldbook, reason: Saved content differs from the installation target');
    expect(presentWorkshopTavernActionError('apply', error, 'zh')).toContain('1 次写入中已确认 0 次');
  });

  it('keeps the shipped wording when a v7 host sent no completion', () => {
    const shipped = new WorkshopTavernBridgeActionError('partial-apply', true, { stage: 'apply-write', field: 'worldbook' });
    expect(workshopTavernStateChange(shipped)).toBe('possibly-partial');
    expect(presentWorkshopTavernActionError('apply', shipped)).toContain('Writing failed partway through');
  });

  it('ignores a completion that contradicts the failure itself', () => {
    const contradictory = new WorkshopTavernBridgeActionError('partial-apply', true, { stage: 'apply-write' }, undefined, {
      persistence: { status: 'recorded', completion: 'not-submitted', confirmedWriteCount: 0, writes: [], omittedWriteCount: 0 },
    });
    expect(workshopTavernStateChange(contradictory)).toBe('possibly-partial');
  });

  it('names the terminal write and every confirmed write when writes were omitted', () => {
    const writes = [
      ...Array.from({ length: 15 }, () => write('character-regexes', 'confirmed')),
      write('managed-worldbook', 'conflict-not-applied'),
    ];
    const bounded = new WorkshopTavernBridgeActionError('partial-apply', true, { stage: 'apply-write' }, undefined, {
      persistence: { status: 'recorded', completion: 'partial-confirmed', confirmedWriteCount: 17, writes, omittedWriteCount: 2 },
    });
    const message = presentWorkshopTavernActionError('apply', bounded);
    expect(message).toContain('17 of 18 writes confirmed');
    expect(message).toContain('(Workshop worldbook) was not applied');
  });

  it('states each completion in Chinese', () => {
    expect(presentWorkshopTavernActionError('apply', partialConfirmed, 'zh')).toContain('（工坊世界书）未生效');
    expect(presentWorkshopTavernActionError('apply', partialUnknown, 'zh')).toContain('是否生效未知');
    expect(presentWorkshopTavernActionError('apply', unknown, 'zh')).toContain('是否生效未知');
  });

  it('copies the completion, writes and outcome the notice states', () => {
    const report = formatWorkshopLocalPreviewFailureDetails([{
      code: 'partial-apply',
      tavernChange: workshopTavernStateChange(partialConfirmed),
      hostEvidence: partialConfirmed.evidence,
    }]);
    expect(report).toContain('Tavern change: partially-written');
    expect(report).toContain('Tavern write completion: partial-confirmed');
    expect(report).toContain('Tavern write 2: managed-worldbook conflict-not-applied (3 ms)');
    expect(formatWorkshopLocalPreviewFailureDetails([{ code: 'partial-apply', hostEvidence: null }]))
      .toContain('Tavern evidence: unavailable');
  });
});

describe('Tavern installation maintenance failure presentation', () => {
  it('asks for a script update when the host cannot maintain installations', () => {
    const local = new WorkshopTavernBridgeTransportError('inspect', 'unsupported');
    expect(presentWorkshopTavernActionError('inspect', local)).toMatch(/DaoYuan Tavern script cannot inspect or repair/);
    expect(presentWorkshopTavernActionError('inspect', local, 'zh')).toContain('道渊酒馆脚本不支持');
    expect(shouldReportWorkshopTavernActionError(local)).toBe(false);
    expect(workshopTavernStateChange(local)).toBe('not-modified');

    const host = new WorkshopTavernBridgeActionError('host-incompatible', false, {
      stage: 'installation-maintenance', reason: 'host-capability-unavailable',
    });
    expect(presentWorkshopTavernActionError('inspect', host)).toMatch(/DaoYuan Tavern script cannot inspect or repair/);
  });

  it('names the maintenance stage, fields and reasons in both locales', () => {
    const expired = new WorkshopTavernBridgeActionError('stale', false, {
      stage: 'installation-maintenance', field: 'repair-target', reason: 'inspection-expired',
    });
    const english = presentWorkshopTavernActionError('prepare-maintenance', expired);
    expect(english).toMatch(/^Repair preparation failed: the installation list is outdated/);
    expect(english).toContain('Workshop installation maintenance');
    expect(english).toContain('Repair target');
    expect(presentWorkshopTavernActionError('prepare-maintenance', expired, 'zh')).toContain('工坊安装维护');

    const incomplete = new WorkshopTavernBridgeActionError('input-invalid', false, {
      stage: 'installation-maintenance', field: 'repair-selection', reason: 'repair-postcondition',
    });
    expect(presentWorkshopTavernActionError('prepare-maintenance', incomplete)).toMatch(/choose a complete repair/);
  });

  it('names a refused in-place replacement before any write in both locales', () => {
    const conflict = new WorkshopTavernBridgeActionError('input-invalid', false, {
      stage: 'target-materialization',
      field: 'replacements',
      reason: 'replacement-conflict',
      packageId: 'daoyuan.core',
      entryId: 'daoyuan.regex.workshop_character_injection_1',
    });
    const english = presentWorkshopTavernActionError('prepare', conflict);
    expect(english).toContain('In-place replacements');
    expect(english).toContain('change the same field differently');
    expect(presentWorkshopTavernActionError('prepare', conflict, 'zh')).toContain('原位替换');
    expect(workshopTavernStateChange(conflict)).toBe('not-modified');

    const mismatch = new WorkshopTavernBridgeActionError('verification-failed', false, {
      stage: 'target-materialization', field: 'replacements', reason: 'replacement-content-mismatch',
    });
    expect(presentWorkshopTavernActionError('prepare', mismatch)).toMatch(/read the character again/iu);
    expect(presentWorkshopTavernActionError('prepare', mismatch, 'zh')).toContain('重新读取角色卡');
    const unsupported = new WorkshopTavernBridgeActionError('input-invalid', false, {
      stage: 'plan-validation', reason: 'plan-unsupported',
    });
    expect(presentWorkshopTavernActionError('prepare', unsupported, 'zh')).toContain('较早的工坊页面');
  });

  it('treats a repair interrupted by the session as possibly written', () => {
    const ended = new WorkshopTavernSessionTerminatedError({ interruptedOperation: 'apply-maintenance' });
    expect(presentWorkshopTavernActionError('apply-maintenance', ended)).toMatch(/partially applied/);
    expect(workshopTavernStateChange(ended)).toBe('unknown');
  });

  it('names a failed Worldbook deletion in the write completion', () => {
    const failure = new WorkshopTavernBridgeActionError('partial-apply', true, { stage: 'apply-write' }, undefined, {
      persistence: {
        status: 'recorded',
        completion: 'partial-confirmed',
        confirmedWriteCount: 1,
        writes: [
          { target: 'character-binding', outcome: 'confirmed', elapsedMs: 2 },
          { target: 'worldbook-deletion', outcome: 'conflict-not-applied', elapsedMs: 3 },
        ],
        omittedWriteCount: 0,
      },
    });
    expect(presentWorkshopTavernActionError('apply-maintenance', failure)).toContain('(Workshop worldbook deletion) was not applied');
  });
});

describe('Worldbook cache conflict presentation and diagnostics', () => {
  const preflightConflict = new WorkshopTavernBridgeActionError(
    'stale',
    false,
    { stage: 'apply-preflight', field: 'worldbook', reason: 'conflict-cache-diverged' },
    'action_cache_preflight_01',
    {
      persistence: {
        status: 'recorded',
        completion: 'not-submitted',
        confirmedWriteCount: 0,
        writes: [],
        omittedWriteCount: 0,
      },
      verification: { status: 'not-reached' },
      cacheConflict: {
        status: 'recorded',
        entryCounts: { cached: 101, expected: 102 },
        differences: [
          { scope: 'book', change: 'changed', field: 'extensions' },
          { scope: 'entry', change: 'expected-only', uid: 102 },
          { scope: 'entry', change: 'cached-only', uid: 205 },
          { scope: 'entry', change: 'changed', uid: 5, field: 'content' },
          { scope: 'entry', change: 'cached-only', uid: 5, field: null },
        ],
        truncated: true,
      },
    },
  );

  const partialConflict = new WorkshopTavernBridgeActionError(
    'partial-apply',
    true,
    { stage: 'apply-write', field: 'worldbook', reason: 'conflict-cache-diverged' },
    'action_cache_partial_01',
    {
      persistence: {
        status: 'recorded',
        completion: 'partial-confirmed',
        confirmedWriteCount: 1,
        writes: [
          { target: 'character-regexes', outcome: 'confirmed', elapsedMs: 12 },
          { target: 'managed-worldbook', outcome: 'conflict-not-applied', elapsedMs: 4 },
        ],
        omittedWriteCount: 0,
      },
      verification: { status: 'not-reached' },
      cacheConflict: {
        status: 'recorded',
        entryCounts: { cached: 101, expected: 101 },
        differences: [{ scope: 'entry', change: 'changed', uid: 7, field: 'constant' }],
        truncated: false,
      },
    },
  );

  it('reports only the conflict that follows an earlier write', () => {
    expect(workshopTavernStateChange(preflightConflict)).toBe('not-modified');
    expect(shouldReportWorkshopTavernActionError(preflightConflict)).toBe(false);
    expect(workshopTavernStateChange(partialConflict)).toBe('partially-written');
    expect(shouldReportWorkshopTavernActionError(partialConflict)).toBe(true);
  });

  it.each([
    { locale: 'en', saved: 'saved target', notWritten: 'nothing was written', partial: '1 of 2 writes confirmed', recovery: 'reload Tavern' },
    { locale: 'zh', saved: '已保存内容', notWritten: '未写入任何修改', partial: '2 次写入中已确认 1 次', recovery: '刷新酒馆' },
  ] as const)('explains cache recovery and partial writes in $locale', ({ locale, saved, notWritten, partial, recovery }) => {
    const before = presentWorkshopTavernActionError('apply', preflightConflict, locale);
    expect(before).toContain(notWritten);
    const after = presentWorkshopTavernActionError('apply', partialConflict, locale);
    expect(after).toContain(partial);
    for (const message of [before, after]) {
      expect(message).toContain(saved);
      expect(message).toContain(recovery);
    }
  });

  it.each([
    { completion: 'unknown', initial: [], refused: 'conflict-not-applied' },
    { completion: 'partial-unknown', initial: [{ target: 'character-regexes', outcome: 'confirmed', elapsedMs: 3 }], refused: 'not-submitted' },
  ] as const)('identifies the earlier unknown primary write and the refused managed write for $completion', ({ completion, initial, refused }) => {
    const error = new WorkshopTavernBridgeActionError('partial-apply', true, partialConflict.diagnostic, undefined, {
      persistence: {
        status: 'recorded', completion, confirmedWriteCount: initial.length, omittedWriteCount: 0,
        writes: [
          ...initial,
          { target: 'primary-worldbook', outcome: 'unknown', elapsedMs: 7 },
          { target: 'managed-worldbook', outcome: refused, elapsedMs: 4 },
        ],
      },
    });
    const english = presentWorkshopTavernActionError('apply', error);
    expect(english).toContain('(Workshop worldbook) was not applied');
    expect(english).toMatch(/earlier write \(main worldbook entry switches\).*unknown/u);
    expect(english).toContain('reload Tavern');
    const chinese = presentWorkshopTavernActionError('apply', error, 'zh');
    expect(chinese).toMatch(/先前的写入（主世界书词条开关）是否生效未知/u);
    expect(chinese).toContain('（工坊世界书）未生效');
    expect(chinese).toContain('刷新酒馆');
  });

  it.each([
    { locale: 'en', earlier: 'Whether earlier writes took effect is unknown', all: 'Whether the unconfirmed writes took effect is unknown' },
    { locale: 'zh', earlier: '先前的写入是否生效未知', all: '未确认的写入是否生效未知' },
  ] as const)('uses plural wording for the unconfirmed writes in $locale', ({ locale, earlier, all }) => {
    const writes = [
      { target: 'primary-worldbook', outcome: 'unknown', elapsedMs: 3 },
      { target: 'managed-worldbook', outcome: 'unknown', elapsedMs: 4 },
    ] as const;
    const message = (bindingRefused: boolean) => presentWorkshopTavernActionError('apply',
      new WorkshopTavernBridgeActionError('partial-apply', true, undefined, undefined, {
        persistence: {
          status: 'recorded', completion: 'unknown', confirmedWriteCount: 0, omittedWriteCount: 0,
          writes: bindingRefused ? [...writes, { target: 'character-binding', outcome: 'conflict-not-applied', elapsedMs: 1 }] : [...writes],
        },
      }), locale);
    expect(message(true)).toContain(earlier);
    expect(message(false)).toContain(all);
  });

  it.each([0, 1])('includes omitted uncertain writes when %i earlier uncertain writes are visible', (visibleUnknown) => {
    const confirmed = 15 - visibleUnknown;
    const error = new WorkshopTavernBridgeActionError('partial-apply', true, partialConflict.diagnostic, undefined, {
      persistence: {
        status: 'recorded', completion: 'partial-unknown', confirmedWriteCount: confirmed, omittedWriteCount: 1,
        writes: [
          ...Array.from({ length: 15 }, (_, i) => ({
            target: 'primary-worldbook' as const,
            outcome: i < confirmed ? 'confirmed' as const : 'unknown' as const,
            elapsedMs: 3,
          })),
          { target: 'managed-worldbook', outcome: 'conflict-not-applied', elapsedMs: 4 },
        ],
      },
    });
    const message = presentWorkshopTavernActionError('apply', error);
    expect(message).toMatch(/earlier writes.*unknown/u);
    expect(message).toContain('(Workshop worldbook) was not applied');
  });

  it.each([
    ['partial-confirmed', 'confirmed', 'not-submitted'],
    ['unknown', 'unknown', 'conflict-not-applied'],
  ] as const)('reports the refused write after a pre-submission timeout with %s completion', (completion, first, last) => {
    const error = new WorkshopTavernBridgeActionError('partial-apply', true,
      { stage: 'apply-write', field: 'worldbook', reason: 'host-operation-timeout' }, undefined, {
        persistence: {
          status: 'recorded', completion, confirmedWriteCount: first === 'confirmed' ? 1 : 0, omittedWriteCount: 0,
          writes: [
            { target: 'primary-worldbook', outcome: first, elapsedMs: 4 },
            { target: 'managed-worldbook', outcome: last, elapsedMs: 30000 },
          ],
        },
      });
    const message = presentWorkshopTavernActionError('apply', error);
    expect(message).toContain('(Workshop worldbook) was not applied');
    expect(message).not.toContain('pending operation');
  });

  it.each([
    { locale: 'en', field: 'Character scripts', saved: 'saved target', recovery: 'reload Tavern', partial: /changed partially/giu },
    { locale: 'zh', field: '角色脚本', saved: '已保存内容', recovery: '刷新酒馆', partial: /可能已部分改变/gu },
  ] as const)('uses target-neutral guidance for script cache refusals and states a partial change once in $locale',
    ({ locale, field, saved, recovery, partial }) => {
      const diagnostic = { stage: 'apply-write', field: 'character-scripts', reason: 'conflict-cache-diverged' } as const;
      const before = new WorkshopTavernBridgeActionError('stale', false, diagnostic);
      const after = new WorkshopTavernBridgeActionError('write-failed', true, diagnostic);
      for (const failure of [before, after]) {
        const message = presentWorkshopTavernActionError('apply', failure, locale);
        expect(message).toContain(field);
        expect(message).toContain(saved);
        expect(message).toContain(recovery);
      }
      expect(presentWorkshopTavernActionError('apply', after, locale).match(partial)).toHaveLength(1);
    });

  it('copies bounded book-level, one-sided entry and entry-field cache differences', () => {
    const report = formatWorkshopLocalPreviewFailureDetails([{
      code: 'stale',
      tavernChange: workshopTavernStateChange(preflightConflict),
      hostEvidence: preflightConflict.evidence,
    }]);
    expect(report).toContain('Tavern change: not-modified');
    expect(report).toContain('Tavern write completion: not-submitted (0 of 0 writes confirmed)');
    expect(report).toContain('Tavern Worldbook cache conflict: cached 101 entries, persisted 102 entries');
    expect(report).toContain('Tavern Worldbook cache difference 1: book level: field extensions (changed)');
    expect(report).toContain('Tavern Worldbook cache difference 2: entry UID 102 (persisted only)');
    expect(report).toContain('Tavern Worldbook cache difference 3: entry UID 205 (cached only)');
    expect(report).toContain('Tavern Worldbook cache difference 4: entry UID 5, field content (changed)');
    expect(report).toContain('Tavern Worldbook cache difference 5: entry UID 5, unrepresentable field (cached only)');
    expect(report).toContain('Tavern Worldbook cache differences truncated: more differences omitted');
  });

  it('labels expected-only differences from a superseded revision in the copied report', () => {
    const report = formatWorkshopLocalPreviewFailureDetails([{
      code: 'stale',
      hostEvidence: { cacheConflict: {
        status: 'recorded', baseline: 'superseded', entryCounts: { cached: 2, expected: 3 },
        differences: [{ scope: 'entry', uid: 7, change: 'expected-only' }], truncated: false,
      } },
    }]);
    expect(report).toContain('cached 2 entries, superseded revision 3 entries');
    expect(report).toContain('(vs superseded revision)');
    expect(report).toContain('UID 7 (superseded only)');
  });

  it('reports an omitted cacheConflict section without hiding the other evidence', () => {
    const report = formatWorkshopLocalPreviewFailureDetails([{
      code: 'stale',
      hostEvidence: {
        persistence: {
          status: 'recorded',
          completion: 'not-submitted',
          confirmedWriteCount: 0,
          writes: [],
          omittedWriteCount: 0,
        },
        cacheConflict: { status: 'omitted', reason: 'schema-invalid', issueCount: 2 },
      },
    }]);
    expect(report).toContain('Tavern write completion: not-submitted (0 of 0 writes confirmed)');
    expect(report).toContain('Tavern Worldbook cache conflict: omitted (schema-invalid, 2 issues)');
  });
});
