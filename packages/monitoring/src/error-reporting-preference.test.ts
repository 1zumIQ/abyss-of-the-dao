/** @vitest-environment jsdom */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  readErrorReportingPreference,
  subscribeErrorReportingPreference,
  ERROR_REPORTING_STORAGE_KEY,
  writeErrorReportingPreference,
} from '@daoyuan/monitoring/error-reporting-preference';

const enabledEnvelope = JSON.stringify({ schemaVersion: 1, data: { enabled: true } });

describe('error reporting preference', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('defaults off and rejects corrupt, incomplete, and future stored values', () => {
    expect(readErrorReportingPreference()).toEqual({ enabled: false, storageAvailable: true });
    for (const stored of [
      '{',
      JSON.stringify({ schemaVersion: 1, data: {} }),
      JSON.stringify({ schemaVersion: 2, data: { enabled: true } }),
      JSON.stringify({ schemaVersion: 1, data: { enabled: 'true' } }),
    ]) {
      window.localStorage.setItem(ERROR_REPORTING_STORAGE_KEY, stored);
      expect(readErrorReportingPreference()).toEqual({ enabled: false, storageAvailable: true });
    }
  });

  it('persists the choice across module reloads and exposes same-tab state changes', async () => {
    const observed: boolean[] = [];
    const unsubscribe = subscribeErrorReportingPreference(() => {
      observed.push(readErrorReportingPreference().enabled);
    });

    expect(writeErrorReportingPreference(true)).toBe(true);
    vi.resetModules();
    const reloaded = await import('@daoyuan/monitoring/error-reporting-preference');
    expect(reloaded.readErrorReportingPreference().enabled).toBe(true);

    expect(writeErrorReportingPreference(false)).toBe(true);
    expect(reloaded.readErrorReportingPreference().enabled).toBe(false);
    expect(observed).toEqual([true, false]);
    unsubscribe();
  });

  it('fails closed on a read failure and a failed opt-out despite an older enabled value', () => {
    window.localStorage.setItem(ERROR_REPORTING_STORAGE_KEY, enabledEnvelope);
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });
    expect(readErrorReportingPreference()).toEqual({ enabled: false, storageAvailable: false });
    getItem.mockRestore();

    const removeItem = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });
    expect(writeErrorReportingPreference(false)).toBe(false);
    expect(readErrorReportingPreference()).toEqual({ enabled: false, storageAvailable: false });
    removeItem.mockRestore();
    window.dispatchEvent(new StorageEvent('storage', { key: ERROR_REPORTING_STORAGE_KEY }));
    expect(readErrorReportingPreference()).toEqual({ enabled: false, storageAvailable: false });
    expect(writeErrorReportingPreference(false)).toBe(true);
    expect(readErrorReportingPreference()).toEqual({ enabled: false, storageAvailable: true });
  });

  it('does not enable when a storage write cannot be read back', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => undefined);
    expect(writeErrorReportingPreference(true)).toBe(false);
    expect(readErrorReportingPreference()).toEqual({ enabled: false, storageAvailable: false });
    setItem.mockRestore();

    expect(writeErrorReportingPreference(true)).toBe(true);
    expect(readErrorReportingPreference()).toEqual({ enabled: true, storageAvailable: true });
  });

  it('exposes the updated choice when another tab changes storage', () => {
    const observed: boolean[] = [];
    const unsubscribe = subscribeErrorReportingPreference(() => {
      observed.push(readErrorReportingPreference().enabled);
    });
    window.localStorage.setItem(ERROR_REPORTING_STORAGE_KEY, enabledEnvelope);
    window.dispatchEvent(new StorageEvent('storage', {
      key: ERROR_REPORTING_STORAGE_KEY,
      newValue: enabledEnvelope,
    }));
    window.localStorage.removeItem(ERROR_REPORTING_STORAGE_KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: ERROR_REPORTING_STORAGE_KEY }));
    expect(observed).toEqual([true, false]);
    unsubscribe();
  });
});
