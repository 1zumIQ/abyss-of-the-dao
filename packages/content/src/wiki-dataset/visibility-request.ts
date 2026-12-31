/** Shared by the site's SWR hook and the Tavern widget, which runs outside React. */
export function readWikiVisibility(path: string, signal?: AbortSignal): Promise<boolean> {
  return fetch(path, { method: 'HEAD', cache: 'no-store', credentials: 'omit', redirect: 'error', signal })
    .then(response => response.status === 204);
}
