'use client';

import { parseAsString, useQueryStates } from 'nuqs';
import { useCallback, useMemo } from 'react';

import {
  AUTHORING_DASHBOARD_QUERY_FIELDS,
  DEFAULT_AUTHORING_DASHBOARD_QUERY,
  workshopAuthoringDashboardQuerySchemaV1,
  type WorkshopAuthoringDashboardQueryV1,
} from '@daoyuan/editor/authoring/domain/dashboard-page';

type UrlKey = Exclude<(typeof AUTHORING_DASHBOARD_QUERY_FIELDS)[number], 'limit'>;
const URL_KEYS = AUTHORING_DASHBOARD_QUERY_FIELDS.filter((key): key is UrlKey => key !== 'limit');

const parsers = Object.fromEntries(URL_KEYS.map((key) => [key, parseAsString])) as Record<UrlKey, typeof parseAsString>;

/** Filter changes rewrite the current entry: Back leaves the dashboard instead of undoing filters. */
const URL_OPTIONS = Object.freeze({ history: 'replace' as const, shallow: true });

function decodeField<Key extends Exclude<UrlKey, 'query'>>(
  key: Key,
  value: string | null,
): WorkshopAuthoringDashboardQueryV1[Key] {
  if (value === null) return DEFAULT_AUTHORING_DASHBOARD_QUERY[key];
  const parsed = workshopAuthoringDashboardQuerySchemaV1.shape[key].safeParse(value);
  return parsed.success
    ? parsed.data as WorkshopAuthoringDashboardQueryV1[Key]
    : DEFAULT_AUTHORING_DASHBOARD_QUERY[key];
}

/**
 * The Creation Center's list query lives in the URL, so opening a draft and returning (Back or the editor's
 * return link) restores scope, search, filters, sort and page. Each malformed value falls back to its default
 * alone. The search text stays verbatim while typing; requests trim and normalize it. The page size is not
 * user-controlled and stays out of the URL.
 */
export function useDashboardQueryState(): readonly [
  WorkshopAuthoringDashboardQueryV1,
  (next: WorkshopAuthoringDashboardQueryV1) => void,
] {
  const [raw, setRaw] = useQueryStates(parsers, URL_OPTIONS);
  const query = useMemo<WorkshopAuthoringDashboardQueryV1>(() => ({
    ownership: decodeField('ownership', raw.ownership),
    query: raw.query ?? DEFAULT_AUTHORING_DASHBOARD_QUERY.query,
    type: decodeField('type', raw.type),
    stage: decodeField('stage', raw.stage),
    sort: decodeField('sort', raw.sort),
    stat: decodeField('stat', raw.stat),
    offset: decodeField('offset', raw.offset),
    limit: DEFAULT_AUTHORING_DASHBOARD_QUERY.limit,
  }), [raw]);
  const setQuery = useCallback((next: WorkshopAuthoringDashboardQueryV1) => {
    const encoded = {} as Record<UrlKey, string | null>;
    for (const key of URL_KEYS) {
      const value = next[key];
      encoded[key] = value === DEFAULT_AUTHORING_DASHBOARD_QUERY[key] ? null : String(value);
    }
    void setRaw(encoded);
  }, [setRaw]);
  return [query, setQuery] as const;
}
