import { describe, expect, it, vi } from 'vitest';
import {
  WorkshopRuntimeAdmissionError,
  brandWorkshopTavernFailure,
} from '../runtime/contracts';
import { WorkshopBootstrapError } from './bootstrap-error';
import { showWorkshopBootstrapFailure } from './bootstrap-notice';

function notice(failure: unknown) {
  const error = vi.fn();
  showWorkshopBootstrapFailure({ toastr: { error } } as unknown as Window, failure);
  return error.mock.calls[0]!;
}

describe('Workshop bootstrap failure notice', () => {
  it('offers an escalation for unknown errors without exposing arbitrary payloads', () => {
    const [message, title, options] = notice(new TypeError('<private error payload>'));
    expect(title).toContain('startup error');
    expect(message).toContain('still fails');
    expect(message).toContain('[DaoYuan Workshop]');
    expect(message).not.toContain('private error payload');
    expect(options).toMatchObject({ timeOut: 0, closeButton: true, escapeHtml: true });
  });

  it('asks for a whole-page upgrade only for a recognized legacy runtime', () => {
    const [message, title] = notice(new WorkshopRuntimeAdmissionError('legacy'));
    expect(title).toContain('page refresh');
    expect(message).toContain('Save');
    expect(message).toContain('refresh Tavern');
  });

  it('explains persistent release conflicts and asks to check both script scopes', () => {
    const [message, title] = notice(new WorkshopRuntimeAdmissionError('different-release'));
    expect(title).toContain('version conflict');
    expect(message).toContain('global and character scripts');
    expect(message).toContain('version and channel');
  });

  it.each([
    ['foreign', 'Conflicting Workshop scripts'],
    ['incompatible', 'Incompatible'],
    ['disposing', 'is closing'],
    ['disposed', 'stopped'],
    ['incomplete', 'did not finish starting'],
  ] as const)('explains the runtime state for %s', (reason, titleFragment) => {
    const [message, title] = notice(new WorkshopRuntimeAdmissionError(reason));
    expect(title).toContain(titleFragment);
    expect(message).toContain('error details');
  });

  it.each([
    ['helper-api-missing', 'Tavern Helper'],
    ['host-api-missing', 'Tavern Helper'],
    ['host-unavailable', 'through Tavern Helper'],
    ['context-unavailable', 'Tavern information'],
    ['character-refresh-unavailable', 'reload the character'],
    ['character-refresh-timeout', 'refresh Tavern'],
    ['controller-timeout', 'Check your connection'],
    ['public-api-conflict', 'conflicting'],
    ['public-api-publication-failed', 'Tavern Helper is enabled'],
    ['button-api-missing', '/dymod'],
    ['slash-command-unavailable', 'Workshop button'],
    ['slash-command-registration-failed', 'same command'],
  ] as const)('provides actionable guidance for %s', (reason, guidance) => {
    const [message] = notice(new WorkshopBootstrapError(reason, 'private details'));
    expect(message).toContain(guidance);
    expect(message).not.toContain('private details');
  });

  it('does not infer a known diagnosis from an arbitrary error message', () => {
    const [, title] = notice(new Error('JS-Slash-Runner initializeGlobal is unavailable'));
    expect(title).toContain('startup error');
  });

  it('names the missing interface and its restore path for capability failures', () => {
    const [message, title] = notice(new WorkshopBootstrapError(
      'host-api-missing',
      'JS-Slash-Runner capability is missing: getCurrentCharacterId',
      'getCurrentCharacterId',
    ));
    expect(title).toContain('Tavern features unavailable');
    expect(message).toContain('getCurrentCharacterId');
    expect(message).toContain('Tavern Helper');
    expect(message).toContain('[DaoYuan Workshop]');
  });

  it('renders a capability failure without the template placeholder when the name is absent', () => {
    const [message] = notice(new WorkshopBootstrapError('host-api-missing', 'capability is missing'));
    expect(message).not.toContain('{capability}');
  });

  it('recognizes a foreign realm copy of the classified errors through the reason brand', () => {
    const foreignRealmError = new Error('Workshop runtime has been disposed');
    brandWorkshopTavernFailure(foreignRealmError, 'disposed');
    const [message, title] = notice(foreignRealmError);
    expect(title).toContain('stopped');
    expect(message).toContain('error details');
  });

  it('escalates a reason this release does not recognize instead of guessing', () => {
    const futureReleaseError = new Error('Workshop runtime requires a newer loader');
    brandWorkshopTavernFailure(futureReleaseError, 'future-reason');
    const [message, title] = notice(futureReleaseError);
    expect(title).toContain('startup error');
    expect(message).not.toContain('future-reason');
  });

  it('does not replace the original failure when host presentation is unavailable', () => {
    expect(() => showWorkshopBootstrapFailure({} as Window, new Error('original'))).not.toThrow();
    expect(() => showWorkshopBootstrapFailure({ toastr: { error() { throw new Error('host'); } } } as unknown as Window,
      new Error('original'))).not.toThrow();
  });
});
