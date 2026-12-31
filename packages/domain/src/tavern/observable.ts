import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import { encodeCanonicalJsonBytes } from '@daoyuan/schema/canonical-json';
import * as z from 'zod';

import {
  workshopTavernObservedRegexSchemaV1,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernRegexV1,
} from './regex';
import {
  migrateWorkshopTavernObservedWorldbookEntryV1,
  workshopTavernObservedWorldbookEntrySchemaV1,
  workshopTavernObservedWorldbookEntrySchemaV2,
  type WorkshopTavernObservedWorldbookEntryV1,
  type WorkshopTavernObservedWorldbookEntryV2,
} from './worldbook';

// What Tavern observes of a managed entry, and the hash CardManifests publish for it.

export const WORKSHOP_TAVERN_OBSERVABLE_HASH_DOMAIN_V1 =
  'daoyuan.workshop.tavern-observable.v1' as const;

const workshopTavernWorldbookObservableContentSchemaV1 =
  workshopTavernObservedWorldbookEntrySchemaV1.omit({
    uid: true,
    name: true,
    enabled: true,
  });
const workshopTavernObservedWorldbookEntryCompatibilitySchema = z.union([
  workshopTavernObservedWorldbookEntrySchemaV2,
  workshopTavernObservedWorldbookEntrySchemaV1,
]);
export const workshopTavernRegexObservableContentSchemaV1 =
  workshopTavernObservedRegexSchemaV1.omit({
    id: true,
    scriptName: true,
    enabled: true,
  });
const workshopTavernWorldbookObservableContentSchemaV2 =
  workshopTavernObservedWorldbookEntrySchemaV2.omit({
    uid: true,
    name: true,
    enabled: true,
  });

export const workshopTavernObservableEntrySchemaV1 =
  z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('worldbook'),
      content: workshopTavernWorldbookObservableContentSchemaV1,
    }),
    z.strictObject({
      kind: z.literal('regex'),
      content: workshopTavernRegexObservableContentSchemaV1,
    }),
  ]);

export type WorkshopTavernObservableEntryV1 = z.infer<
  typeof workshopTavernObservableEntrySchemaV1
>;

export const workshopTavernObservableEntrySchemaV2 =
  z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('worldbook'),
      content: workshopTavernWorldbookObservableContentSchemaV2,
    }),
    z.strictObject({
      kind: z.literal('regex'),
      content: workshopTavernRegexObservableContentSchemaV1,
    }),
  ]);

export type WorkshopTavernObservableEntryV2 = z.infer<
  typeof workshopTavernObservableEntrySchemaV2
>;

export function createWorkshopTavernObservableEntryV1(
  input: z.input<typeof workshopTavernObservableEntrySchemaV1>,
): WorkshopTavernObservableEntryV1 {
  return workshopTavernObservableEntrySchemaV1.parse(input);
}

/** Only the six shipped fields participate in the CardManifest V1 hash. */
function worldbookObservableV1(
  { strategy, position, content, probability, recursion, effect }: z.output<typeof workshopTavernWorldbookObservableContentSchemaV1>,
): WorkshopTavernObservableEntryV1 {
  return { kind: 'worldbook', content: { strategy, position, content, probability, recursion, effect } };
}

export function projectWorkshopTavernWorldbookObservableV1(
  input: WorkshopTavernObservedWorldbookEntryV1
    | WorkshopTavernObservedWorldbookEntryV2,
): WorkshopTavernObservableEntryV1 {
  return worldbookObservableV1(workshopTavernObservedWorldbookEntryCompatibilitySchema.parse(input));
}

export function projectWorkshopTavernWorldbookObservableV2(
  input: WorkshopTavernObservedWorldbookEntryV1
    | WorkshopTavernObservedWorldbookEntryV2,
): WorkshopTavernObservableEntryV2 {
  const current = workshopTavernObservedWorldbookEntrySchemaV2.safeParse(input);
  const parsed = current.success
    ? current.data
    : migrateWorkshopTavernObservedWorldbookEntryV1(workshopTavernObservedWorldbookEntrySchemaV1.parse(input));
  return projectVerifiedTavernWorldbook(parsed);
}

/** The observable schema is the observed entry minus these three locator/switch fields. */
export function projectVerifiedTavernWorldbook(
  { uid: _uid, name: _name, enabled: _enabled, ...content }: WorkshopTavernObservedWorldbookEntryV2,
): WorkshopTavernObservableEntryV2 {
  return { kind: 'worldbook', content };
}

export function projectWorkshopTavernRegexObservableV1(
  input: WorkshopTavernObservedRegexV1 | WorkshopTavernRegexV1,
): WorkshopTavernObservableEntryV1 {
  return projectVerifiedTavernRegex(workshopTavernObservedRegexSchemaV1.parse(input));
}

export function projectVerifiedTavernRegex(
  { id: _id, scriptName: _name, enabled: _enabled, ...content }: WorkshopTavernObservedRegexV1 | WorkshopTavernRegexV1,
): Extract<WorkshopTavernObservableEntryV2, { kind: 'regex' }> {
  return { kind: 'regex', content: { substituteRegex: 0, ...content } };
}

/** Explicitly preserves the shipped CardManifest V1 observable hash lineage. */
export function projectWorkshopTavernObservableV2ToV1(
  input: WorkshopTavernObservableEntryV2,
): WorkshopTavernObservableEntryV1 {
  // Callers pass a decoded V2 entry. Regex has the same schema in both versions.
  if (input.kind === 'regex') return input;
  return worldbookObservableV1(input.content);
}

/**
 * Builds the shared CardManifest fingerprint input. Published Worldbook
 * sources already require NFC and LF. Bring the observed body into that form
 * for comparison while keeping the original text in the Tavern snapshot.
 */
export function workshopTavernObservableHashPayloadV1(
  entry: WorkshopTavernObservableEntryV1,
): Readonly<{
  domain: typeof WORKSHOP_TAVERN_OBSERVABLE_HASH_DOMAIN_V1;
  entry: WorkshopTavernObservableEntryV1;
}> {
  const fingerprintEntry = workshopTavernObservableEntrySchemaV1.parse(entry);
  if (fingerprintEntry.kind === 'worldbook') {
    fingerprintEntry.content.content = fingerprintEntry.content.content
      .replaceAll(/\r\n?/gu, '\n')
      .normalize('NFC');
  }
  return Object.freeze({
    domain: WORKSHOP_TAVERN_OBSERVABLE_HASH_DOMAIN_V1,
    entry: fingerprintEntry,
  });
}

/** The hash a CardManifest binding publishes for what Tavern observes of an entry. */
export async function workshopTavernObservableHashV1(
  entry: WorkshopTavernObservableEntryV1,
  digest: (bytes: Uint8Array) => Promise<string> = digestSha256Hex,
): Promise<string> {
  return `sha256:${await digest(encodeCanonicalJsonBytes(workshopTavernObservableHashPayloadV1(entry)))}`;
}
