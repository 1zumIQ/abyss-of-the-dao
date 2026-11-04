import type { WorkshopTavernOwnershipEvidence } from '@daoyuan/domain/tavern';

import type { WorkshopTavernOwnershipScan } from '../adapters';
import {
  decodeWorkshopTavernBindingEntry,
  decodeWorkshopTavernLedgerEntry,
  workshopTavernWorldbookName,
  type WorkshopTavernCharacterBindingV1,
  type WorkshopTavernHostWorldbookEntry,
  type WorkshopTavernInstallationLedger,
} from '../domain';

type Decoded<Data> = Readonly<{ entry: WorkshopTavernHostWorldbookEntry; data: Data }>;

export type OwnershipReason = WorkshopTavernOwnershipEvidence['candidates'][number]['reasons'][number];

/**
 * What one Workshop book's control entries prove, before any ownership
 * decision: the named and decodable Bindings and Ledgers, and whether their
 * single values agree with each other, with `characterId` and with the name.
 * A comparison that needs exactly one decoded value is null otherwise.
 */
export type WorkshopWorldbookControls = Readonly<{
  name: string;
  bindingCount: number;
  ledgerCount: number;
  bindings: readonly Decoded<WorkshopTavernCharacterBindingV1>[];
  ledgers: readonly Decoded<WorkshopTavernInstallationLedger>[];
  claimsCharacter: boolean;
  characterMatches: boolean | null;
  installationMatches: boolean | null;
  expectedNameMatches: boolean | null;
}>;

export function evaluateWorkshopWorldbookControls(
  worldbook: WorkshopTavernOwnershipScan['ownershipWorldbooks'][number],
  characterId: string,
): WorkshopWorldbookControls {
  const named = (kind: 'binding' | 'ledger') => worldbook.controls.filter((entry) => entry.kind === kind);
  const valid = (kind: 'binding' | 'ledger') => named(kind).flatMap((candidate) => (
    candidate.status === 'valid' ? [candidate.entry] : []
  ));
  const bindings = valid('binding').flatMap((entry) => {
    const data = decodeWorkshopTavernBindingEntry(entry);
    return data === null ? [] : [{ entry, data }];
  });
  const ledgers = valid('ledger').flatMap((entry) => {
    const data = decodeWorkshopTavernLedgerEntry(entry);
    return data === null ? [] : [{ entry, data }];
  });
  return {
    name: worldbook.name,
    bindingCount: named('binding').length,
    ledgerCount: named('ledger').length,
    bindings,
    ledgers,
    claimsCharacter: bindings.some(({ data }) => data.characterId === characterId),
    characterMatches: bindings.length === 1 ? bindings[0].data.characterId === characterId : null,
    installationMatches: bindings.length === 1 && ledgers.length === 1
      ? bindings[0].data.installationId === ledgers[0].data.installationId : null,
    expectedNameMatches: ledgers.length === 1
      ? worldbook.name === workshopTavernWorldbookName(ledgers[0].data.installationId) : null,
  };
}

/**
 * Why a book that is bound to, or claims, the evaluated character cannot be
 * its one installation. An unbound book must also carry its expected name.
 */
export function workshopWorldbookOwnershipReasons(
  controls: WorkshopWorldbookControls,
  bound: boolean,
): OwnershipReason[] {
  const reasons: OwnershipReason[] = [];
  if (controls.bindingCount !== 1) reasons.push('binding-count');
  if (controls.ledgerCount !== 1) reasons.push('ledger-count');
  if (controls.bindings.length !== controls.bindingCount) reasons.push('invalid-binding');
  if (controls.ledgers.length !== controls.ledgerCount) reasons.push('invalid-ledger');
  if (controls.characterMatches === false) reasons.push('character-mismatch');
  if (controls.installationMatches === false) reasons.push('installation-mismatch');
  if (!bound && controls.expectedNameMatches === false) reasons.push('name-mismatch');
  return reasons;
}

/** Safe local locator facts of one evaluated book, without its reasons. */
export function workshopWorldbookOwnershipEvidence(
  controls: WorkshopWorldbookControls,
  bound: boolean,
): WorkshopTavernOwnershipEvidence['candidates'][number] {
  // Slice by code point first so a truncated name never contains a lone surrogate.
  const name = Array.from(controls.name).slice(0, 80).join('');
  return {
    worldbookName: name,
    nameTruncated: name !== controls.name,
    bound,
    bindingCount: controls.bindingCount,
    ledgerCount: controls.ledgerCount,
    validBindingCount: controls.bindings.length,
    validLedgerCount: controls.ledgers.length,
    characterMatches: controls.characterMatches,
    installationMatches: controls.installationMatches,
    expectedNameMatches: controls.expectedNameMatches,
    reasons: [],
  };
}
