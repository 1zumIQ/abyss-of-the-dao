import { describe, expect, it } from 'vitest';

import { presentWorkshopTavernActionError } from './tavern-action-error';
import {
  WorkshopTavernBridgeActionError,
  WorkshopTavernBridgeTransportError,
  WorkshopTavernSessionTerminatedError,
} from './errors';
import {
  formatWorkshopLocalPreviewFailureDetails,
  workshopTavernStateOutcome,
} from './tavern-diagnostics';

describe('Tavern action failure presentation', () => {
  it('requires verification after an apply acknowledgement times out', () => {
    const message = presentWorkshopTavernActionError('apply',
      new WorkshopTavernBridgeActionError('apply-outcome-unknown', true));

    expect(message).toMatch(/may.*partially.*applied/i);
    expect(message).toMatch(/reopen.*Workshop/i);
    expect(message).toMatch(/verify.*before continuing/i);
  });

  it('reports an observed-text limit in UTF-16 code units without exposing content', () => {
    const message = presentWorkshopTavernActionError('capture',
      new WorkshopTavernBridgeActionError('host-incompatible', false, {
        stage: 'content-projection',
        field: 'character-regex.replace-string',
        reason: 'size-limit-exceeded',
      }));

    expect(message).toContain("4194304 UTF-16 code units");
    expect(message).toContain("Current character Regex replacement text");
    expect(message).not.toContain('MiB');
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
      }))).toContain("Installation content or apply plan validation failed");
    expect(presentWorkshopTavernActionError('capture',
      new WorkshopTavernBridgeActionError('host-incompatible', false, {
        stage: 'content-projection',
      }))).toContain("Local Tavern data cannot be read safely");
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
    expect(present('readback-mismatch')).toContain('could not confirm that local state matches');
    expect(present('readback-mismatch')).toContain('Character main worldbook entries');
    expect(present('readback-mismatch')).toContain('differs from the installation target');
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

  it('presents the action, guidance and diagnostic in Chinese', () => {
    const message = presentWorkshopTavernActionError('capture',
      new WorkshopTavernBridgeActionError('host-incompatible', false, {
        stage: 'content-projection',
        field: 'character-regex.replace-string',
        reason: 'size-limit-exceeded',
      }), 'zh');
    expect(message).toContain('读取当前角色失败');
    expect(message).toContain('4194304 个 UTF-16 代码单元');
    expect(message).not.toMatch(/failed|Diagnostic/u);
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
    ['apply', new WorkshopTavernBridgeTransportError('apply', 'not-delivered'), 'not-modified', /did not finish/i],
  ] as const)('keeps the %s guidance and copied outcome %#', (action, error, outcome, guidance) => {
    expect(workshopTavernStateOutcome(error)).toBe(outcome);
    expect(presentWorkshopTavernActionError(action, error)).toMatch(guidance);
    expect(formatWorkshopLocalPreviewFailureDetails([{ code: 'fixture', outcome }]))
      .toContain(`State outcome: ${outcome}`);
  });
});
