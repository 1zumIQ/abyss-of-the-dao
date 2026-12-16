/**
 * The route handler that serves the Workshop Lore directory and the Workshop
 * search session. Workshop Lore entry pages load it in the browser, so a
 * stored entry page renders its entry and neighbours alone and a directory or
 * search change refreshes this one response instead of every entry page. See
 * "Page refresh" in docs/architecture/wiki-datasets-and-workshop-publishing.md.
 */
export const WORKSHOP_LORE_DIRECTORY_PATH = '/api/v1/workshop-lore/directory';
