'use client';

import useSWR from 'swr';
import { WORKSHOP_WIKI_VISIBILITY_PATH } from '@daoyuan/content/wiki-dataset/routes';

/** Stored Wiki and Workshop pages reveal links only after the Wiki admits browsing. */
export function useWorkshopWikiVisibility(check = true): boolean {
  const { data, error } = useSWR<boolean, Error>(check ? WORKSHOP_WIKI_VISIBILITY_PATH : null, async (path: string) => {
    const response = await fetch(path, { method: 'HEAD', cache: 'no-store', credentials: 'omit' });
    return response.status === 204;
  });
  return check && error === undefined && data === true;
}
