import type { DirectoryInjectionStatus } from '@daoyuan/card-data/directory-injection/contract';
import { workshopDirectoryController, type WorkshopDirectory } from '@daoyuan/domain/tavern/directory-contract';

const reads = workshopDirectoryController.controllers.flatMap(controller => controller.reads);
const original = (body: string) => reads.reduce((text, { before, after }) => text.replace(after, () => before), body);
const repeated = (body: string) => reads.reduce((text, { after }) => text.replace(after, () => `${after}\n${after}`), body);
const indented = (body: string) => reads.reduce((text, { after }) => text.replace(after, () => `\t${after}  \r`), body);
const formatted = (body: string) => body.replaceAll('<%- ', '<%-  ').replaceAll(' ?? ', ' ??\r\n  ');
const noted = (body: string) => `${body}\nLocal note`;
const rewritten = () => 'Local';

/**
 * Shared states of a card whose official injection patches are installed. The
 * assessment's own test runs every vector; chat and the Preview Worker each
 * run them end to end, so both surfaces give one answer.
 */
export const directoryInjectionVectors: readonly Readonly<{
  name: string;
  /** What the character's Workshop book records for the injection's targets. */
  records: 'all' | 'one-controller-missing' | 'none' | 'no-book';
  /** Edits to the injected primary book, by UID. */
  bodies?: Readonly<Record<number, (body: string) => string>>;
  /** Null for a card that reads its own directories. */
  expected: Readonly<Omit<DirectoryInjectionStatus, 'affected'> & { filtered: readonly WorkshopDirectory[] }> | null;
}>[] = [
  { name: 'an original card', records: 'no-book', bodies: { 93: original, 155: original }, expected: null },
  { name: 'an original card with other packages', records: 'none', bodies: { 93: original, 155: original }, expected: null },
  {
    name: 'complete records', records: 'all',
    expected: { reason: null, recovery: null, filtered: ['factions', 'characters', 'immortalCharacters'] },
  },
  {
    name: 'local notes that keep every read', records: 'all', bodies: { 93: noted, 155: noted },
    expected: { reason: null, recovery: null, filtered: ['factions', 'characters', 'immortalCharacters'] },
  },
  {
    name: 'indentation and trailing space around signed reads', records: 'all', bodies: { 93: indented, 155: indented },
    expected: { reason: null, recovery: null, filtered: ['factions', 'characters', 'immortalCharacters'] },
  },
  {
    name: 'wrapped reads and CR-only directory rows', records: 'all',
    bodies: { 93: formatted, 155: formatted, 5: body => body.replaceAll('\n', '\r') },
    expected: { reason: null, recovery: null, filtered: ['factions', 'characters', 'immortalCharacters'] },
  },
  {
    name: 'only formatted reads with no installation', records: 'none', bodies: { 93: formatted, 155: formatted },
    expected: { reason: 'injection-unrecorded', recovery: null, filtered: [] },
  },
  {
    name: 'a second inline read of another controller’s directory', records: 'all',
    bodies: { 155: body => body + '\nLocal <%-  await getwi(null, "玄天界关键人物") -%>' },
    expected: { reason: 'controller-incomplete', recovery: null, filtered: ['factions', 'characters'] },
  },
  {
    name: 'a formatted duplicate of a signed read', records: 'all',
    bodies: { 93: body => body + '\n' + formatted(reads[0]!.after) },
    expected: { reason: 'controller-incomplete', recovery: null, filtered: ['immortalCharacters'] },
  },
  {
    name: 'a working indented read cannot authorize rewriting an unrecorded controller', records: 'none', bodies: { 155: indented },
    expected: { reason: 'injection-unrecorded', recovery: null, filtered: [] },
  },
  {
    name: 'an indented original beside its injected read', records: 'all',
    bodies: { 93: body => `${body}\n  ${reads[0]!.before} ` },
    expected: { reason: 'controller-incomplete', recovery: null, filtered: ['immortalCharacters'] },
  },
  {
    name: 'an inline original beside an indented signed read', records: 'all',
    bodies: { 155: body => `${indented(body)}\n目录：${workshopDirectoryController.controllers[1].reads[0]!.before}` },
    expected: { reason: 'controller-incomplete', recovery: null, filtered: ['factions', 'characters'] },
  },
  {
    name: 'an indented duplicate read', records: 'all', bodies: { 93: body => indented(repeated(body)) },
    expected: { reason: 'controller-incomplete', recovery: null, filtered: ['immortalCharacters'] },
  },
  {
    name: 'no Workshop worldbook', records: 'no-book',
    expected: { reason: 'managed-worldbook-missing', recovery: 'record', filtered: [] },
  },
  {
    name: 'no injection records', records: 'none',
    expected: { reason: 'injection-unrecorded', recovery: 'record', filtered: [] },
  },
  {
    name: 'one controller without a record', records: 'one-controller-missing',
    expected: { reason: 'injection-unrecorded', recovery: 'record', filtered: [] },
  },
  {
    name: 'no Workshop worldbook and one original controller', records: 'no-book', bodies: { 93: original },
    expected: { reason: 'managed-worldbook-missing', recovery: 'record', filtered: [] },
  },
  {
    name: 'no Workshop worldbook and an edited controller', records: 'no-book', bodies: { 155: noted },
    expected: { reason: 'managed-worldbook-missing', recovery: null, filtered: [] },
  },
  {
    name: 'a read outside the controllers', records: 'no-book', bodies: { 93: original, 155: original, 36: body => `${body}\n${reads[0]!.after}` },
    expected: { reason: 'managed-worldbook-missing', recovery: null, filtered: [] },
  },
  {
    name: 'one controller back to the original', records: 'all', bodies: { 93: original },
    expected: { reason: 'controller-original', recovery: 'restore', filtered: ['immortalCharacters'] },
  },
  {
    name: 'both controllers back to the original', records: 'all', bodies: { 93: original, 155: original },
    expected: { reason: 'controller-original', recovery: 'restore', filtered: [] },
  },
  {
    name: 'a repeated read', records: 'all', bodies: { 93: repeated },
    expected: { reason: 'controller-incomplete', recovery: null, filtered: ['immortalCharacters'] },
  },
  {
    name: 'a rewritten controller', records: 'all', bodies: { 155: rewritten },
    expected: { reason: 'controller-changed', recovery: null, filtered: ['factions', 'characters'] },
  },
  {
    name: 'a rewritten directory', records: 'all', bodies: { 5: rewritten },
    expected: { reason: 'rows-invalid', recovery: null, filtered: ['factions', 'characters'] },
  },
];
