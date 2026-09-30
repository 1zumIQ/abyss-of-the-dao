/** @vitest-environment jsdom */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  readWorkshopErrorReportingPreference,
  subscribeWorkshopErrorReportingPreference,
  WORKSHOP_ERROR_REPORTING_STORAGE_KEY,
  writeWorkshopErrorReportingPreference,
} from './error-reporting-preference';

const enabledEnvelope = JSON.stringify({ schemaVersion: 1, data: { enabled: true } });

describe('Workshop error reporting preference', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('defaults off and rejects corrupt, incomplete, and future stored values', () => {
    expect(readWorkshopErrorReportingPreference()).toEqual({ enabled: false, storageAvailable: true });
    for (const stored of [
      '{',
      JSON.stringify({ schemaVersion: 1, data: {} }),
      JSON.stringify({ schemaVersion: 2, data: { enabled: true } }),
      JSON.stringify({ schemaVersion: 1, data: { enabled: 'true' } }),
    ]) {
      window.localStorage.setItem(WORKSHOP_ERROR_REPORTING_STORAGE_KEY, stored);
      expect(readWorkshopErrorReportingPreference()).toEqual({ enabled: false, storageAvailable: true });
    }
  });

  it('only enables after a versioned write can be read back and publishes same-tab changes', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeWorkshopErrorReportingPreference(listener);

    expect(writeWorkshopErrorReportingPreference(true)).toBe(true);
    expect(window.localStorage.getItem(WORKSHOP_ERROR_REPORTING_STORAGE_KEY)).toBe(enabledEnvelope);
    expect(readWorkshopErrorReportingPreference().enabled).toBe(true);
    expect(listener).toHaveBeenCalledOnce();

    expect(writeWorkshopErrorReportingPreference(false)).toBe(true);
    expect(readWorkshopErrorReportingPreference().enabled).toBe(false);
    expect(window.localStorage.getItem(WORKSHOP_ERROR_REPORTING_STORAGE_KEY)).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it('fails closed on a read failure and a failed opt-out despite an older enabled value', () => {
    window.localStorage.setItem(WORKSHOP_ERROR_REPORTING_STORAGE_KEY, enabledEnvelope);
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });
    expect(readWorkshopErrorReportingPreference()).toEqual({ enabled: false, storageAvailable: false });
    getItem.mockRestore();

    const removeItem = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });
    expect(writeWorkshopErrorReportingPreference(false)).toBe(false);
    expect(readWorkshopErrorReportingPreference()).toEqual({ enabled: false, storageAvailable: false });
    removeItem.mockRestore();
    window.dispatchEvent(new StorageEvent('storage', { key: WORKSHOP_ERROR_REPORTING_STORAGE_KEY }));
    expect(readWorkshopErrorReportingPreference()).toEqual({ enabled: false, storageAvailable: false });
    expect(writeWorkshopErrorReportingPreference(false)).toBe(true);
    expect(readWorkshopErrorReportingPreference()).toEqual({ enabled: false, storageAvailable: true });
  });

  it('does not enable when a storage write cannot be read back', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => undefined);
    expect(writeWorkshopErrorReportingPreference(true)).toBe(false);
    expect(readWorkshopErrorReportingPreference()).toEqual({ enabled: false, storageAvailable: false });
    setItem.mockRestore();

    expect(writeWorkshopErrorReportingPreference(true)).toBe(true);
    expect(readWorkshopErrorReportingPreference()).toEqual({ enabled: true, storageAvailable: true });
  });

  it('publishes relevant cross-tab changes', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeWorkshopErrorReportingPreference(listener);
    window.localStorage.setItem(WORKSHOP_ERROR_REPORTING_STORAGE_KEY, enabledEnvelope);
    window.dispatchEvent(new StorageEvent('storage', {
      key: WORKSHOP_ERROR_REPORTING_STORAGE_KEY,
      newValue: enabledEnvelope,
    }));
    expect(listener).toHaveBeenCalledOnce();
    expect(readWorkshopErrorReportingPreference().enabled).toBe(true);

    window.dispatchEvent(new StorageEvent('storage', { key: 'unrelated' }));
    expect(listener).toHaveBeenCalledOnce();
    unsubscribe();
  });
});
