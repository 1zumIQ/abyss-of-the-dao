import type { WorkshopDirectory } from '@daoyuan/domain/tavern/directory-contract';
import { z } from 'zod';

import type { WorkshopCharacters } from './content';
import type { DaoyuanWorkshopPublicApi } from './public-api';

export const WORKSHOP_TAVERN_BRIDGE_KEY =
  '__DaoYuanWorkshopTavernBridge__' as const;
export const WORKSHOP_TAVERN_RUNTIME_KEY =
  '__DaoyuanWorkshopRuntime__' as const;
export const DAOYUAN_WORKSHOP_PUBLIC_API_KEY =
  'DaoyuanWorkshopAPI' as const;

export type WorkshopTavernRuntimeRegistration = Readonly<z.output<typeof REGISTRATION_SCHEMA>>;

type WorkshopTavernHostApi = Readonly<{
  registerBridge(registration: WorkshopTavernRuntimeRegistration): void;
  open(): void;
  close(): void;
  uninstall(): void;
}>;

export type DaoyuanWorkshopRuntime = WorkshopTavernHostApi & Readonly<{
  api: DaoyuanWorkshopPublicApi;
  lifecycle: WorkshopRuntimeLifecycle;
  characters: WorkshopCharacters;
  directories?: Readonly<Record<WorkshopDirectory, () => Promise<string | null>>>;
}>;

const registrationId = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u);
const REGISTRATION_SCHEMA = z.object({
  releaseId: registrationId,
  buildId: registrationId.optional(),
  channel: z.enum(['prod', 'preview']),
  workshopOrigin: z.string().refine((value) => {
    try {
      const parsed = new URL(value);
      return (parsed.protocol === 'https:' || parsed.protocol === 'http:')
        && parsed.origin === value
        && parsed.username === '' && parsed.password === ''
        && parsed.pathname === '/' && parsed.search === '' && parsed.hash === '';
    } catch {
      return false;
    }
  }),
});
const LIFECYCLE_STATE_SCHEMA = z.enum(['active', 'disposing', 'disposed']);
const LEGACY_PUBLIC_API_OWNER = Symbol.for('daoyuan.workshop.runtime.public-api-owner');

export type WorkshopRuntimeAdmissionReason =
  | 'legacy' | 'foreign' | 'incompatible' | 'different-release'
  | 'disposing' | 'disposed' | 'incomplete';

export class WorkshopRuntimeAdmissionError extends Error {
  constructor(readonly reason: WorkshopRuntimeAdmissionReason, options?: ErrorOptions) {
    const messages: Record<WorkshopRuntimeAdmissionReason, string> = {
      legacy: 'Workshop runtime requires a whole-page upgrade',
      foreign: 'Workshop runtime globals are already owned',
      incompatible: 'Workshop runtime lifecycle is incompatible',
      'different-release': 'Workshop bootstrap does not match the loaded controller',
      disposing: 'Workshop runtime disposal is pending',
      disposed: 'Workshop runtime has been disposed',
      incomplete: 'Workshop runtime initialization is incomplete',
    };
    super(messages[reason], options);
    this.name = 'WorkshopRuntimeAdmissionError';
    brandWorkshopTavernFailure(this, reason);
  }
}

export function readWorkshopTavernGlobal(target: object, key: PropertyKey): unknown {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(target, key);
    if (descriptor === undefined && !(key in target)) return undefined;
    if (descriptor && 'value' in descriptor) return descriptor.value;
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Only a host proxy or exotic global throws here; it is treated as occupied and refused with the admission error below.
  } catch {
    // An unreadable or inherited global remains occupied by its existing owner.
  }
  throw new WorkshopRuntimeAdmissionError('foreign');
}

export type WorkshopRuntimeLifecycle = Readonly<{
  owner: 'daoyuan-workshop';
  version: 1;
  registration: WorkshopTavernRuntimeRegistration;
  getState(): z.infer<typeof LIFECYCLE_STATE_SCHEMA>;
}>;

// Inspect property descriptors, never execute a historical or foreign getter.
function ownData(value: unknown, key: PropertyKey): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && 'value' in descriptor ? descriptor.value : undefined;
}

// Classified failures carry their reason across the loader and controller
// bundles, whose class copies live in different realms; readers validate the
// branded string against the reasons they know.
const WORKSHOP_TAVERN_FAILURE_REASON =
  Symbol.for('@daoyuan/workshop/tavern/failure-reason');

export function brandWorkshopTavernFailure(target: object, reason: string): void {
  Object.defineProperty(target, WORKSHOP_TAVERN_FAILURE_REASON, { value: reason });
}

export function readWorkshopTavernFailureReason(failure: unknown): unknown {
  return ownData(failure, WORKSHOP_TAVERN_FAILURE_REASON);
}

function frozenObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null && Object.isFrozen(value);
}

export function normalizeWorkshopTavernRegistration(
  input: unknown,
): WorkshopTavernRuntimeRegistration {
  if (typeof input === 'object' && input !== null && 'buildId' in input) {
    const descriptor = Object.getOwnPropertyDescriptor(input, 'buildId');
    if (!descriptor || !('value' in descriptor)) {
      throw new WorkshopRuntimeAdmissionError('incompatible');
    }
  }
  const parsed = REGISTRATION_SCHEMA.safeParse({
    releaseId: ownData(input, 'releaseId'),
    buildId: ownData(input, 'buildId'),
    channel: ownData(input, 'channel'),
    workshopOrigin: ownData(input, 'workshopOrigin'),
  });
  if (!parsed.success) throw new WorkshopRuntimeAdmissionError('incompatible');
  return Object.freeze(parsed.data);
}

export function sameWorkshopTavernRegistration(
  first: WorkshopTavernRuntimeRegistration,
  second: WorkshopTavernRuntimeRegistration,
): boolean {
  return first.releaseId === second.releaseId && first.channel === second.channel
    && first.workshopOrigin === second.workshopOrigin && first.buildId === second.buildId;
}

type WorkshopRuntimeInspection =
  | Readonly<{ kind: 'absent' | 'legacy' | 'foreign' | 'incompatible' }>
  | Readonly<{ kind: 'current'; runtime: DaoyuanWorkshopRuntime }>;

export function inspectDaoyuanWorkshopRuntime(
  runtime: unknown,
  publicApi: unknown,
): WorkshopRuntimeInspection {
  if (runtime === undefined && publicApi === undefined) return { kind: 'absent' };
  try {
    if (!frozenObject(runtime)) return { kind: 'foreign' };
    const open = ownData(runtime, 'open');
    const supportsHost = typeof open === 'function'
      && ['registerBridge', 'close', 'uninstall']
        .every((key) => typeof ownData(runtime, key) === 'function');
    const api = ownData(runtime, 'api');
    if (api === undefined) {
      const images = frozenObject(publicApi)
        ? Object.getOwnPropertyDescriptor(publicApi, 'images') : undefined;
      return supportsHost && frozenObject(publicApi)
        && ownData(runtime, LEGACY_PUBLIC_API_OWNER) === publicApi
        && ownData(publicApi, 'open') === open
        && typeof images?.get === 'function' && images.set === undefined
        ? { kind: 'legacy' } : { kind: 'foreign' };
    }
    if (!frozenObject(api) || publicApi !== undefined && api !== publicApi) {
      return { kind: 'foreign' };
    }
    const supportsImagesApi = ownData(api, 'open') === open
      && typeof ownData(api, 'getImages') === 'function';
    if (!Object.hasOwn(runtime, 'lifecycle')) {
      return supportsHost && supportsImagesApi ? { kind: 'legacy' } : { kind: 'foreign' };
    }
    const lifecycle = ownData(runtime, 'lifecycle');
    const owner = ownData(lifecycle, 'owner');
    if (owner !== undefined && owner !== 'daoyuan-workshop') return { kind: 'foreign' };
    const registration = ownData(lifecycle, 'registration');
    const getState = ownData(lifecycle, 'getState');
    if (!supportsHost || !supportsImagesApi
      || !frozenObject(lifecycle) || owner !== 'daoyuan-workshop'
      || ownData(lifecycle, 'version') !== 1 || !frozenObject(registration)
      || typeof getState !== 'function' || typeof ownData(api, 'getEntry') !== 'function') {
      return { kind: 'incompatible' };
    }
    try {
      normalizeWorkshopTavernRegistration(registration);
      LIFECYCLE_STATE_SCHEMA.parse(getState.call(lifecycle));
    } catch {
      return { kind: 'incompatible' };
    }
    return { kind: 'current', runtime: runtime as DaoyuanWorkshopRuntime };
  } catch {
    return { kind: 'foreign' };
  }
}

export function requireMatchingWorkshopRuntime(
  runtime: DaoyuanWorkshopRuntime,
  registration: WorkshopTavernRuntimeRegistration,
): void {
  const inspected = inspectDaoyuanWorkshopRuntime(runtime, undefined);
  if (inspected.kind !== 'current') {
    throw new WorkshopRuntimeAdmissionError(inspected.kind === 'absent' ? 'incomplete' : inspected.kind);
  }
  const state = runtime.lifecycle.getState();
  if (state !== 'active') throw new WorkshopRuntimeAdmissionError(state);
  if (!sameWorkshopTavernRegistration(
    runtime.lifecycle.registration,
    normalizeWorkshopTavernRegistration(registration),
  )) throw new WorkshopRuntimeAdmissionError('different-release');
}

export type { DaoyuanWorkshopPublicApi };
