/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { createPreviewContextFixture } from '@daoyuan/previewer/testing/workshop-preview-context';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

import { tavernStatusOf, useTavernStatus } from './tavern-status';

type Tavern = WorkshopPreviewContextValue['tavern'];

const ready: Tavern['bridge'] = { status: 'ready', releaseId: 'release-1', generation: 1, dismissible: true };
const failed: Tavern['bridge'] = {
  status: 'failed', reason: 'bridge-unavailable',
  failure: { failureId: '76f711c7-fcef-4db4-902b-b0c67f956ae2', operation: 'connection_deadline', code: 'connection-timeout' },
};
const expired = (dismissible: boolean): Tavern['bridge'] => ({ status: 'invalidated', reason: 'closed', dismissible });
const saving: Tavern['operation'] = {
  status: 'applying', state: null, preview: { snapshotId: 's', previewId: 'p', planHash: 'a'.repeat(64) },
};
const failedRead: Tavern['operation'] = { status: 'failed', action: 'capture', message: { kind: 'text', key: 'checkIncomplete' } };

function preview(tavern: Partial<Tavern>, hasCard: boolean, readOnly = false) {
  return createPreviewContextFixture(
    { card: hasCard ? { status: 'exact', coreVersion: '5.7.1' } : null, readOnly },
    { tavern: { bridge: ready, operation: { status: 'idle' }, snapshotAvailable: false, ...tavern } },
  );
}

afterEach(() => { act(() => setClientLocale('en')); });

describe('Tavern status', () => {
  it.each([
    ['connecting', { bridge: { status: 'connecting' } }, false, 'connecting'],
    ['before the first read', {}, false, 'none'],
    ['during the first read', { operation: { status: 'capturing' } }, false, 'reading'],
    ['after a failed first read', { operation: failedRead }, false, 'read-failed'],
    ['with a verified baseline', { snapshotAvailable: true }, true, 'read'],
    ['after a failed reread kept the card', { operation: failedRead }, true, 'previous'],
    ['after the failed reread’s notice is gone', {}, true, 'previous'],
    ['with a save to confirm', { snapshotAvailable: true, operation: { status: 'prepared', preview: saving.preview } }, true, 'prepared'],
    ['during a save', { snapshotAvailable: true, operation: saving }, true, 'saving'],
    ['when the session closes during a save', { bridge: expired(false), operation: saving }, true, 'saving'],
    ['after the connection failed', { bridge: failed }, false, 'failed'],
    ['after the session ended', { bridge: expired(true) }, true, 'expired'],
  ] satisfies [string, Partial<Tavern>, boolean, string][])('tells %s apart', (_name, tavern, hasCard, status) => {
    expect(tavernStatusOf(preview(tavern, hasCard))).toBe(status);
  });

  // The expired check data makes the session read-only, which disables Read again while Tavern stays connected.
  it.each([[true, 'tavern.reopenPrevious'], [false, 'tavern.reopen']] as const)('sends a read-only session back to Tavern (card: %s)', (hasCard, detail) => {
    const { result } = renderHook(() => useTavernStatus(preview({}, hasCard, true)), { wrapper: LocaleProvider });
    expect(result.current).toMatchObject({
      status: 'expired', detail: translate(localPreviewMessages, 'en', detail), outdated: hasCard,
    });
  });

  // Each names a step the page still offers: another read, or opening Workshop again once it can be closed.
  it.each((['en', 'zh'] as const).flatMap(locale => ([
    [locale, 'a card whose reread failed', { operation: failedRead }, true, 'tavern.previous', 'tavern.previous.detail'],
    [locale, 'an ended session with a card', { bridge: expired(true) }, true, 'tavern.expired', 'tavern.reopenPrevious'],
    [locale, 'an ended session without a card', { bridge: expired(true) }, false, 'tavern.expired', 'tavern.reopen'],
    [locale, 'a failed connection', { bridge: failed }, false, 'tavern.failed', 'tavern.reopen'],
    [locale, 'a session ended by an unconfirmed save', { bridge: expired(false) }, true, 'tavern.expired', 'tavern.reopenLater'],
  ] satisfies [string, string, Partial<Tavern>, boolean, keyof typeof localPreviewMessages.en, keyof typeof localPreviewMessages.en][]
  )))('says in %s what to do about %s', (locale, _name, tavern, hasCard, title, detail) => {
    act(() => setClientLocale(locale));
    const { result } = renderHook(() => useTavernStatus(preview(tavern, hasCard)), { wrapper: LocaleProvider });
    expect(result.current).toMatchObject({
      title: translate(localPreviewMessages, locale, title),
      detail: translate(localPreviewMessages, locale, detail),
      outdated: hasCard,
    });
  });
});
