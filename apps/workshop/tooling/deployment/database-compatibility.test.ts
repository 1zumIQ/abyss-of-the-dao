import { getTableConfig } from 'drizzle-orm/pg-core';
import { expect, it, vi } from 'vitest';

import * as schema from '@daoyuan/database/workshop/schema';
import { missingWorkshopSchemaColumns, workshopSchemaColumnsCodec } from '@daoyuan/database/workshop/schema-columns';

import { proveWorkshopDatabase } from './database-compatibility';

const origin = 'https://workshop.example';

/** Every column this version reads, as a fully migrated database answers. */
function currentColumns() {
  const columns: Record<string, string[]> = {};
  for (const name of missingWorkshopSchemaColumns({})) {
    const [table, column] = name.split('.') as [string, string];
    (columns[table] ??= []).push(column);
  }
  return columns;
}

function running(response: Response) {
  return vi.fn<typeof fetch>().mockResolvedValue(response);
}

const answering = (columns: Record<string, string[]>) => running(Response.json(workshopSchemaColumnsCodec.encode(columns)));

it('accepts a database that has every column this version reads', async () => {
  const request = answering(currentColumns());
  await expect(proveWorkshopDatabase(origin, request)).resolves.toBe('compatible');
  expect(String(request.mock.calls[0]![0])).toBe(`${origin}/workshop/api/healthz/database`);
});

it('refuses a version that reads a column its database lacks, and names it', async () => {
  const columns = currentColumns();
  const table = getTableConfig(schema.workshopRegistrySnapshots).name;
  columns[table] = columns[table]!.filter((column) => column !== 'publisher_projection_changed');
  await expect(proveWorkshopDatabase(origin, answering(columns)))
    .rejects.toThrow(`${table}.publisher_projection_changed`);
});

it.each([401, 404])('lets the first version with the route replace one that answers %i', async (status) => {
  const response = new Response(null, { status, headers: { 'X-Daoyuan-Zone': 'workshop' } });
  await expect(proveWorkshopDatabase(origin, running(response))).resolves.toBe('unsupported');
});

it.each([
  ['an edge refusal the Worker never saw', new Response(null, { status: 401 })],
  ['Production closed for maintenance', new Response(null, { status: 403, headers: { 'X-Daoyuan-Zone': 'workshop' } })],
  ['an unavailable database', new Response(null, { status: 503, headers: { 'X-Daoyuan-Zone': 'workshop' } })],
  ['an unreadable answer', Response.json({ schemaVersion: 1, data: 'none' })],
])('refuses %s', async (_case, response) => {
  await expect(proveWorkshopDatabase(origin, running(response))).rejects.toThrow();
});
