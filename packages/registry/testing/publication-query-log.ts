import type { ReturnedRowsEntry } from '@daoyuan/database/testing/workshop/query-log';

export function requestSourceRowsRead(entries: readonly ReturnedRowsEntry[]): number {
  return entries
    .filter(({ query }) => (
      query.startsWith('select ')
      && query.includes('"workshop_registry_publication_requests"')
      && query.includes('"source_envelope"')
    ))
    .reduce((total, { rowCount }) => total + rowCount, 0);
}
