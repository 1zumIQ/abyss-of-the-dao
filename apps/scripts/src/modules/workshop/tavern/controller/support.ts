import { digestWorkshopSha256 } from '@daoyuan/catalog/embed/protocol/workshop-crypto';
import type {
  WorkshopTavernApplyPlanV1,
  WorkshopTavernFailureDiagnostic,
  WorkshopTavernObservedRegexV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import {
  controlEntryKindOf,
  type WorkshopTavernHostWorldbookEntry,
  type WorkshopTavernInstallationLedger,
} from '../domain';

const SOURCE_TARGET_APPLY_HASH_DOMAIN =
  'daoyuan.workshop.tavern.source-target-apply.v1';

export type PlanEntryIdentity = Readonly<{
  packageId: string;
  version: string;
  artifactSha256: string;
  entryId: string;
  kind: 'worldbook' | 'character' | 'regex';
}>;

export type ResolvedWorldbookEntry = Readonly<{
  identity: PlanEntryIdentity;
  entry: WorkshopTavernHostWorldbookEntry;
}>;

export type ResolvedRegexEntry = Readonly<{
  identity: PlanEntryIdentity & Readonly<{ kind: 'regex' }>;
  expected: WorkshopTavernObservedRegexV1 | null;
  regex: WorkshopTavernObservedRegexV1;
  mutation: 'none' | 'enabled' | 'content-preserving-unknown'
    | 'content-restoring-signed';
}>;

export type MaterializedSourceRegexEntry = Readonly<{
  identity: PlanEntryIdentity & Readonly<{ kind: 'regex' }>;
  regex: WorkshopTavernObservedRegexV1;
}>;

export type MaterializedApplySource = Readonly<{
  packages: WorkshopTavernInstallationLedger['packages'];
  worldbookEntries: readonly ResolvedWorldbookEntry[];
  regexes: readonly MaterializedSourceRegexEntry[];
}>;

export type MaterializedApplyTarget = Readonly<{
  managedName: string;
  packages: WorkshopTavernInstallationLedger['packages'];
  worldbookEntries: readonly ResolvedWorldbookEntry[];
  regexes: readonly ResolvedRegexEntry[];
}>;

export type FailureField = NonNullable<
  WorkshopTavernFailureDiagnostic['field']
>;

export type FailureReason = NonNullable<
  WorkshopTavernFailureDiagnostic['reason']
>;

/** The package entry a rejection concerns, when the owner knows it. */
type FailureSubject = Readonly<{ packageId: string; entryId?: string }>;

export class WorkshopTavernTargetMaterializationError extends TypeError {
  constructor(
    readonly field: Extract<
      FailureField,
      'plan' | 'regexes' | 'worldbook' | 'worldbook-bindings'
    >,
    readonly reason: FailureReason,
    message: string,
    options?: ErrorOptions & Readonly<{ subject?: FailureSubject }>,
  ) {
    super(message, options);
    this.name = 'WorkshopTavernTargetMaterializationError';
    this.subject = options?.subject;
  }

  readonly subject: FailureSubject | undefined;
}

export function targetMaterializationFailure(
  field: WorkshopTavernTargetMaterializationError['field'],
  reason: FailureReason,
  message: string,
  subject?: FailureSubject,
): never {
  throw new WorkshopTavernTargetMaterializationError(
    field,
    reason,
    message,
    subject === undefined ? undefined : { subject },
  );
}

export function isControlEntry(entry: WorkshopTavernHostWorldbookEntry): boolean {
  return controlEntryKindOf(entry.name) !== null;
}

export function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('');
}

async function domainHash(domain: string, value: unknown): Promise<string> {
  const input = new TextEncoder().encode(requireCanonicalJson({ domain, value }));
  const digest = await digestWorkshopSha256(input);
  return bytesToHex(new Uint8Array(digest));
}

export function entryKey(
  packageId: string,
  entryId: string,
): string {
  return `${packageId}\u0000${entryId}`;
}

function applyHashPayload(
  plan: WorkshopTavernApplyPlanV1,
  target: MaterializedApplyTarget,
) {
  return {
    plan,
    target: {
      managedName: target.managedName,
      packages: target.packages,
      worldbookEntries: target.worldbookEntries,
      regexes: target.regexes.map(({ expected: _expected, ...entry }) => entry),
    },
  };
}

export async function applyHash(
  plan: WorkshopTavernApplyPlanV1,
  target: MaterializedApplyTarget,
): Promise<string> {
  return domainHash(
    SOURCE_TARGET_APPLY_HASH_DOMAIN,
    applyHashPayload(plan, target),
  );
}
