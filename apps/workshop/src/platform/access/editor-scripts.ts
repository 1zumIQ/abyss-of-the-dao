import 'server-only';

import { cache } from 'react';

import { evaluateWorkshopEditorScriptsAvailability } from '#workshop/provider/production-access';

/**
 * Request-scoped Editor script availability passed to Editor as one boolean.
 * The same flag governs script resource authoring mutations (upload, attach and
 * metadata changes), which evaluate it per request on the server. It gates no
 * validation, review, publication or Registry path.
 */
export const readWorkshopEditorScriptAvailability = cache(
  evaluateWorkshopEditorScriptsAvailability,
);
