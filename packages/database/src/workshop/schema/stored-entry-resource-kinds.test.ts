import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, expectTypeOf, it } from 'vitest';
import * as z from 'zod';

import { WORKSHOP_STORED_ENTRY_RESOURCE_KINDS, workshopPrivateResourceKind } from './enums';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../');
const migrationMetaDirectory = resolve(packageRoot, 'migrations/workshop/meta');
const newestSnapshot = readdirSync(migrationMetaDirectory)
  .filter((name) => name.endsWith('_snapshot.json'))
  .sort()
  .at(-1);

if (!newestSnapshot) {
  throw new Error('Workshop migration snapshots are missing');
}

const snapshot = z.object({
  tables: z.record(z.string(), z.object({
    checkConstraints: z.record(z.string(), z.object({
      name: z.string(),
      value: z.string(),
    })),
  }).passthrough()),
  enums: z.record(z.string(), z.object({
    values: z.array(z.string()),
  }).passthrough()),
}).passthrough().parse(JSON.parse(readFileSync(
  resolve(migrationMetaDirectory, newestSnapshot),
  'utf8',
)) as unknown);

const STORED_ENTRY_RESOURCE_KIND_PATTERN = /"resource_kind" in \(([^)]*)\)/u;

describe('Workshop stored entry resource kinds', () => {
  it('renders every entry-content CHECK of the shipped schema from the owner', () => {
    const renderedKinds = WORKSHOP_STORED_ENTRY_RESOURCE_KINDS
      .map((kind) => `'${kind}'`)
      .join(', ');
    const shippedLists = Object.values(snapshot.tables)
      .flatMap((table) => Object.values(table.checkConstraints))
      .flatMap((constraint) => {
        const match = STORED_ENTRY_RESOURCE_KIND_PATTERN.exec(constraint.value);
        return match ? [match[1]] : [];
      });

    expect(shippedLists).toHaveLength(11);
    for (const shippedList of shippedLists) {
      expect(shippedList).toBe(renderedKinds);
    }
  });

  it('stores entry content as private resource kinds', () => {
    const expected = ['image', ...WORKSHOP_STORED_ENTRY_RESOURCE_KINDS];

    expect(snapshot.enums['public.workshop_private_resource_kind']?.values).toEqual(expected);
    expect(workshopPrivateResourceKind.enumValues).toEqual(expected);
  });

  it('keeps the private resource kind enum a literal tuple', () => {
    expectTypeOf(workshopPrivateResourceKind.enumValues)
      .toEqualTypeOf<['image', 'regex_entry', 'script_entry']>();
  });
});
