// @vitest-environment node

import { workshopEntryLabelSchema } from '@daoyuan/domain/dymod/content-text';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_TAVERN_BINDING_ENTRY_NAME,
  WORKSHOP_TAVERN_EXTRA_KEY,
  WORKSHOP_TAVERN_HOST_IDENTITY_LIMITS,
  WORKSHOP_TAVERN_LEDGER_ENTRY_NAME,
  WORKSHOP_TAVERN_WORLD_BOOK_PREFIX,
  controlEntryKindOf,
  createWorkshopTavernControlEntry,
  decodeWorkshopTavernBindingEntry,
  decodeWorkshopTavernLedgerEntry,
  withoutBindingEntries,
  workshopTavernWorldbookName,
  type WorkshopTavernHostWorldbookEntry,
} from './durable-state';

const sha256 = 'a'.repeat(64);
const installationIdArb = fc.uuid({ version: 4 });
// Host character IDs: any non-control text up to the host limit, astral and combining marks included.
const characterIdArb = fc.oneof(
  fc.string({ unit: 'grapheme', minLength: 1, maxLength: 40 }),
  fc.string({ unit: 'grapheme-ascii', minLength: 1, maxLength: 40 }).map((stem) => `${stem}.png`),
  fc.constant('x'.repeat(WORKSHOP_TAVERN_HOST_IDENTITY_LIMITS.characterId)),
).filter((value) => Array.from(value).length <= WORKSHOP_TAVERN_HOST_IDENTITY_LIMITS.characterId
  && !/[\p{Cc}\p{Cs}]/u.test(value));
const uidArb = fc.oneof(fc.nat({ max: 1_000 }), fc.constant(Number.MAX_SAFE_INTEGER));

// Any label the authored-content schema admits: astral, combining and CJK text included.
const labelArb = fc.string({ unit: 'grapheme', minLength: 1, maxLength: 20 })
  .filter((value) => workshopEntryLabelSchema.safeParse(value).success);
const ledgerArb = fc.record({
  installationId: installationIdArb,
  revision: fc.integer({ min: 1, max: 1_000_000 }),
  trustDomain: fc.constantFrom('preview' as const, 'production' as const),
  displayName: labelArb,
  entryName: labelArb,
}).map(({ installationId, revision, trustDomain, displayName, entryName }) => ({
  kind: 'installation-ledger' as const,
  installationId,
  revision,
  registry: { trustDomain, generation: '1', indexSha256: sha256 },
  planHash: sha256,
  packages: [{
    packageId: 'mod:publisher.example',
    displayName,
    installationOwnership: 'automatic' as const,
    version: '1.0.0',
    artifactSha256: sha256,
    releaseDocumentSha256: sha256,
    entries: [{ entryId: 'worldbook-entry', kind: 'worldbook' as const, displayName: entryName, images: [] }],
  }],
  replacements: [],
}));

/** The host persists a Worldbook as JSON; a control entry must survive that trip. */
function persisted(entry: WorkshopTavernHostWorldbookEntry): WorkshopTavernHostWorldbookEntry {
  return JSON.parse(JSON.stringify(entry)) as WorkshopTavernHostWorldbookEntry;
}

describe('Workshop Tavern control entries', () => {
  it('decodes a persisted Binding as written and never as a Ledger', () => {
    fc.assert(
      fc.property(installationIdArb, characterIdArb, uidArb, (installationId, characterId, uid) => {
        const binding = { kind: 'character-binding' as const, installationId, characterId };
        const entry = persisted(createWorkshopTavernControlEntry('binding', uid, binding));
        expect(entry.uid).toBe(uid);
        expect(decodeWorkshopTavernBindingEntry(entry)).toEqual(binding);
        expect(decodeWorkshopTavernLedgerEntry(entry)).toBeNull();
      }),
      { numRuns: 200, seed: 20261215 },
    );
  });

  it('decodes a persisted scriptless Ledger as written, as the shipped v2 envelope, and never as a Binding', () => {
    fc.assert(
      fc.property(ledgerArb, uidArb, (ledger, uid) => {
        const entry = persisted(createWorkshopTavernControlEntry('ledger', uid, ledger));
        expect(entry.extra?.[WORKSHOP_TAVERN_EXTRA_KEY]).toMatchObject({ schemaVersion: 2 });
        expect(decodeWorkshopTavernLedgerEntry(entry)).toEqual(ledger);
        expect(decodeWorkshopTavernBindingEntry(entry)).toBeNull();
      }),
      { numRuns: 150, seed: 20261216 },
    );
  });

  it('classifies only the two exact control names as control entries', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.constantFrom(
            WORKSHOP_TAVERN_BINDING_ENTRY_NAME,
            WORKSHOP_TAVERN_LEDGER_ENTRY_NAME,
            ` ${WORKSHOP_TAVERN_BINDING_ENTRY_NAME}`,
            WORKSHOP_TAVERN_LEDGER_ENTRY_NAME.toUpperCase(),
            WORKSHOP_TAVERN_WORLD_BOOK_PREFIX,
          ),
          fc.anything(),
        ),
        (name) => {
          const expected = name === WORKSHOP_TAVERN_BINDING_ENTRY_NAME
            ? 'binding'
            : name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME ? 'ledger' : null;
          expect(controlEntryKindOf(name)).toBe(expected);
        },
      ),
      { numRuns: 200, seed: 20261217 },
    );
  });

  it('removes exactly the Binding entries from a raw Worldbook and is idempotent', () => {
    const rawEntryArb = fc.oneof(
      fc.constantFrom(
        { comment: WORKSHOP_TAVERN_BINDING_ENTRY_NAME, uid: 1 },
        { comment: WORKSHOP_TAVERN_LEDGER_ENTRY_NAME, uid: 2 },
        { comment: 'User entry', uid: 3 },
        { uid: 4 },
      ),
      fc.anything(),
    );
    fc.assert(
      fc.property(
        fc.dictionary(fc.string({ maxLength: 4 }), rawEntryArb, { maxKeys: 8 }),
        fc.dictionary(fc.constantFrom('name', 'extensions', 'originalData'), fc.jsonValue(), { maxKeys: 3 }),
        (entries, rest) => {
          const raw = { ...rest, entries };
          const stripped = withoutBindingEntries(raw);
          const kept = stripped.entries as Record<string, unknown>;
          for (const [key, value] of Object.entries(entries)) {
            const isBinding = typeof value === 'object' && value !== null && !Array.isArray(value)
              && (value as { comment?: unknown }).comment === WORKSHOP_TAVERN_BINDING_ENTRY_NAME;
            expect(Object.hasOwn(kept, key)).toBe(!isBinding);
            if (!isBinding) expect(kept[key]).toBe(value);
          }
          for (const key of Object.keys(rest)) expect(stripped[key]).toBe(raw[key as keyof typeof raw]);
          expect(withoutBindingEntries(stripped as typeof raw)).toEqual(stripped);
        },
      ),
      { numRuns: 200, seed: 20261218 },
    );
  });

  it('names a managed Worldbook only for a lowercase UUIDv4 installation', () => {
    fc.assert(
      fc.property(installationIdArb, (installationId) => {
        expect(workshopTavernWorldbookName(installationId)).toBe(`${WORKSHOP_TAVERN_WORLD_BOOK_PREFIX}${installationId}`);
        const upper = installationId.toUpperCase();
        if (upper !== installationId) expect(() => workshopTavernWorldbookName(upper)).toThrow();
      }),
      { numRuns: 100, seed: 20261219 },
    );
  });
});
