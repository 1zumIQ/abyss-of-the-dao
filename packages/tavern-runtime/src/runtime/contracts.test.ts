// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import {
  inspectDaoyuanWorkshopRuntime,
  normalizeWorkshopTavernRegistration,
  readWorkshopTavernGlobal,
  requireMatchingWorkshopRuntime,
  sameWorkshopTavernRegistration,
} from './contracts';
import { historicalWorkshopRuntimes } from './__fixtures__/historical-runtimes';

const registration = {
  releaseId: 'release-1', channel: 'prod', workshopOrigin: 'https://example.com',
} as const;

function currentRuntime(options: { version?: number; state?: string; extraApi?: boolean } = {}) {
  const open = vi.fn();
  const api = Object.freeze({ open, getEntry: vi.fn(), getImages: vi.fn(), ...(options.extraApi ? { future: true } : {}) });
  return Object.freeze({
    open, close: vi.fn(), uninstall: vi.fn(), registerBridge: vi.fn(), api,
    characters: Object.freeze({}),
    lifecycle: Object.freeze({
      owner: 'daoyuan-workshop', version: options.version ?? 1,
      registration: Object.freeze({ ...registration }), getState: () => options.state ?? 'active',
    }),
  });
}

describe('Workshop runtime admission', () => {
  it('reads only own data globals, preserving inherited or accessor owners', () => {
    const getter = vi.fn(() => { throw new Error('Foreign global getter'); });
    const accessor = Object.defineProperty({}, 'runtime', { get: getter });
    const inherited = Object.create(accessor) as object;
    expect(readWorkshopTavernGlobal({}, 'runtime')).toBeUndefined();
    const value = Object.freeze({});
    expect(readWorkshopTavernGlobal({ runtime: value }, 'runtime')).toBe(value);
    for (const target of [accessor, inherited, Object.create({ runtime: value }) as object]) {
      expect(() => readWorkshopTavernGlobal(target, 'runtime'))
        .toThrow(expect.objectContaining({ reason: 'foreign' }));
    }
    expect(getter).not.toHaveBeenCalled();
  });

  it.each(historicalWorkshopRuntimes())('recognizes $commit without executing its historical capabilities', ({ runtime, publicApi }) => {
    expect(inspectDaoyuanWorkshopRuntime(runtime, publicApi)).toEqual({ kind: 'legacy' });
    expect(inspectDaoyuanWorkshopRuntime(runtime, Object.freeze({}))).toEqual({ kind: 'foreign' });
  });

  it('recognizes current ownership without an exact public key count', () => {
    const runtime = currentRuntime({ extraApi: true });
    expect(inspectDaoyuanWorkshopRuntime(runtime, runtime.api)).toEqual({ kind: 'current', runtime });
    expect(inspectDaoyuanWorkshopRuntime(runtime, undefined)).toEqual({ kind: 'current', runtime });
    expect(inspectDaoyuanWorkshopRuntime(undefined, undefined)).toEqual({ kind: 'absent' });
    expect(inspectDaoyuanWorkshopRuntime(undefined, runtime.api)).toEqual({ kind: 'foreign' });
  });

  it('rejects future lifecycle versions and unknown lifecycle states', () => {
    for (const runtime of [currentRuntime({ version: 2 }), currentRuntime({ state: 'unknown' })]) {
      expect(inspectDaoyuanWorkshopRuntime(runtime, runtime.api)).toEqual({ kind: 'incompatible' });
    }
  });

  it('separates marked ownership from current API support', () => {
    const current = currentRuntime();
    const api = Object.freeze({ open: current.open });
    const unsupportedApi = Object.freeze({ ...current, api });
    expect(inspectDaoyuanWorkshopRuntime(unsupportedApi, api)).toEqual({ kind: 'incompatible' });
    const unsupportedHost = Object.freeze({ ...current, registerBridge: undefined });
    expect(inspectDaoyuanWorkshopRuntime(unsupportedHost, current.api)).toEqual({ kind: 'incompatible' });
  });

  it('does not execute foreign accessors while recognizing ownership', () => {
    const getter = vi.fn(() => { throw new Error('foreign getter'); });
    const runtime = Object.freeze(Object.defineProperty({}, 'api', { get: getter }));
    expect(inspectDaoyuanWorkshopRuntime(runtime, undefined)).toEqual({ kind: 'foreign' });
    expect(getter).not.toHaveBeenCalled();
    const current = currentRuntime();
    const altered = Object.freeze({ ...current, lifecycle: Object.freeze(Object.defineProperty({}, 'owner', { get: getter })) });
    expect(inspectDaoyuanWorkshopRuntime(altered, current.api)).toEqual({ kind: 'incompatible' });
    expect(getter).not.toHaveBeenCalled();
  });

  it('validates and freezes exact registration identities', () => {
    expect(Object.isFrozen(normalizeWorkshopTavernRegistration(registration))).toBe(true);
    expect(sameWorkshopTavernRegistration(registration, { ...registration })).toBe(true);
    for (const patch of [
      { releaseId: '' }, { releaseId: 'a'.repeat(129) }, { releaseId: 'bad/release' },
      { buildId: '' }, { buildId: 'a'.repeat(129) }, { buildId: 'bad/build' },
      { channel: 'production' }, { workshopOrigin: 'https://example.com/' },
      { workshopOrigin: 'HTTPS://example.com' }, { workshopOrigin: 'ftp://example.com' },
      { workshopOrigin: 'https://user:password@example.com' },
    ]) expect(() => normalizeWorkshopTavernRegistration({ ...registration, ...patch })).toThrow();
    expect(() => normalizeWorkshopTavernRegistration(null)).toThrow();
  });

  it('retains optional local build identity when normalizing registrations', () => {
    const local = { ...registration, releaseId: 'local', buildId: 'build-1' };
    const normalized = normalizeWorkshopTavernRegistration(local);
    expect(normalized).toEqual(local);
    expect(Object.isFrozen(normalized)).toBe(true);
    expect(sameWorkshopTavernRegistration(local, { ...local })).toBe(true);
    expect(sameWorkshopTavernRegistration(local, { ...local, buildId: 'build-2' })).toBe(false);
    expect(sameWorkshopTavernRegistration(local, { ...registration, releaseId: 'local' })).toBe(false);
  });

  it('does not treat an accessor or inherited build identity as an omitted field', () => {
    const getter = vi.fn(() => { throw new Error('Foreign build identity getter'); });
    const accessor = Object.defineProperty({ ...registration }, 'buildId', { get: getter });
    const inherited = Object.assign(Object.create({ buildId: 'build-1' }), registration) as unknown;
    for (const input of [accessor, inherited]) {
      expect(() => normalizeWorkshopTavernRegistration(input))
        .toThrow(expect.objectContaining({ reason: 'incompatible' }));
    }
    expect(getter).not.toHaveBeenCalled();
  });

  it('checks release/channel/origin and liveness without invoking registration or open', () => {
    const value = currentRuntime();
    const inspected = inspectDaoyuanWorkshopRuntime(value, value.api);
    if (inspected.kind !== 'current') throw new Error('Expected current runtime');
    expect(() => requireMatchingWorkshopRuntime(inspected.runtime, registration)).not.toThrow();
    for (const patch of [{ releaseId: 'release-2' }, { channel: 'preview' as const }, { workshopOrigin: 'https://other.example.com' }]) {
      expect(() => requireMatchingWorkshopRuntime(inspected.runtime, { ...registration, ...patch }))
        .toThrow(expect.objectContaining({ reason: 'different-release' }));
    }
    const disposing = currentRuntime({ state: 'disposing' });
    const disposed = inspectDaoyuanWorkshopRuntime(disposing, disposing.api);
    if (disposed.kind !== 'current') throw new Error('Expected current runtime');
    expect(() => requireMatchingWorkshopRuntime(disposed.runtime, registration))
      .toThrow(expect.objectContaining({ reason: 'disposing' }));
    expect(value.registerBridge).not.toHaveBeenCalled();
    expect(value.open).not.toHaveBeenCalled();
  });
});
